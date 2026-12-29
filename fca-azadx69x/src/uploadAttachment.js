const crypto = require("crypto");
const { Readable, PassThrough } = require("stream");
const utils = require("../utils");
// Made by @azadx69x

const MAX_CACHE_BUFFER_BYTES = 15 * 1024 * 1024; // Buffer up to 15 MB for dedup & safe retries
const DEFAULT_MAX_RETRIES = 3;
const RETRY_BASE_MS = 600;

function isTransientUploadErr(err) {
  const code = Number(err?.error || err?.errorCode || 0);
  if (code === 1357001 || code === 1357053 || code === 368 || code === 1357007) return false;
  if (err?.checkpoint || err?.loggedOut) return false;
  const errCode = String(err?.code || "").toUpperCase();
  if (["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EPIPE"].includes(errCode)) {
    return true;
  }
  const status = Number(err?.statusCode || err?.response?.status || 0);
  if (status === 429 || (status >= 500 && status <= 599)) return true;
  const text = String(err?.message || err?.error || err || "");
  return /etimedout|econnreset|enotfound|eai_again|socket hang up|timeout|timed out|\b429\b|\b50[0234]\b/i.test(text);
}

function bufferStreamOrPassthrough(stream, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const cleanup = () => {
      stream.removeListener("data", onData);
      stream.removeListener("end", onEnd);
      stream.removeListener("error", onError);
    };

    const onData = (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > maxBytes) {
        // Overflow: switch to lossless PassThrough containing already-read bytes + rest of stream.
        settled = true;
        cleanup();
        const pt = new PassThrough();
        if (stream.path) pt.path = stream.path;
        if (stream.contentType) pt.contentType = stream.contentType;
        for (const c of chunks) pt.write(c);
        pt.write(buf);
        chunks.length = 0;
        stream.pipe(pt);
        resolve({ buffer: null, fallbackStream: pt });
        return;
      }
      chunks.push(buf);
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ buffer: Buffer.concat(chunks), fallbackStream: null });
    };

    const onError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    stream.on("data", onData);
    stream.on("end", onEnd);
    stream.on("error", onError);
  });
}

function buildFreshStream(buf, filename, contentType) {
  const s = Readable.from([buf]);
  if (filename) s.path = filename;
  if (contentType) s.contentType = contentType;
  return s;
}

module.exports = function (defaultFuncs, api, ctx) {
  async function uploadSingle(original, index) {
    const stream = utils.getAttachmentStream ? utils.getAttachmentStream(original) : original;
    if (!utils.isReadableStream(stream)) {
      throw {
        error:
          "Attachment should be a readable stream and not " +
          utils.getType(original) +
          ".",
      };
    }

    const prepared = utils.prepareAttachment(original, index);
    const filename = prepared && prepared.path ? prepared.path : `attachment_${index}.bin`;
    const contentType =
      (prepared && prepared.contentType) ||
      (utils.getAttachmentContentType ? utils.getAttachmentContentType(original) : null) ||
      undefined;

    const mediaCache = global.coreSuite && global.coreSuite.media ? global.coreSuite.media : null;
    const accountId = (ctx && ctx.userID) || "default";

    // Buffer small/medium streams for SHA-256 dedup & clean stream recreation on retries.
    // Very large streams fall back to direct single-shot upload to protect RAM.
    let buf = null;
    let hash = null;
    let fallbackStream = null;
    const canBuffer = prepared && typeof prepared.on === "function";
    if (canBuffer && mediaCache) {
      const cap = Math.min(MAX_CACHE_BUFFER_BYTES, mediaCache.maxFileBytes || MAX_CACHE_BUFFER_BYTES);
      const readRes = await bufferStreamOrPassthrough(prepared, cap);
      buf = readRes.buffer;
      fallbackStream = readRes.fallbackStream;
      if (buf) {
        hash = crypto.createHash("sha256").update(buf).digest("hex");
        const cachedMeta = mediaCache.getUploadMetadata(accountId, hash);
        if (cachedMeta) {
          return cachedMeta;
        }
      }
    }

    const doPost = async () => {
      const part = buf ? buildFreshStream(buf, filename, contentType) : (fallbackStream || prepared);
      const form = {
        upload_1024: part,
        // Facebook's upload.php treats voice_clip as the generic "this part
        // is media" flag; the response metadata decides the real type. A
        // per-type flag here makes Facebook drop the part (error 1545023).
        voice_clip: "true",
      };
      const resData = await defaultFuncs
        .postFormData(
          "https://upload.facebook.com/ajax/mercury/upload.php",
          ctx.jar,
          form,
          {},
        )
        .then(utils.parseAndCheckLogin(ctx, defaultFuncs));

      const file = utils.extractUploadMetadata
        ? utils.extractUploadMetadata(resData)
        : (resData && resData.payload && resData.payload.metadata
          ? resData.payload.metadata[0]
          : null);
      if (!file) {
        const reason =
          (resData && (resData.errorDescription || resData.errorSummary || resData.error)) ||
          "Upload failed: Facebook returned no attachment metadata.";
        throw typeof reason === "string" ? { error: reason } : reason;
      }
      return file;
    };

    let uploaded;
    if (buf && mediaCache && typeof mediaCache.uploadWithRetry === "function") {
      uploaded = await mediaCache.uploadWithRetry(doPost);
    } else if (buf) {
      let attempt = 0;
      while (true) {
        try {
          uploaded = await doPost();
          break;
        } catch (err) {
          if (attempt >= DEFAULT_MAX_RETRIES || !isTransientUploadErr(err)) throw err;
          attempt++;
          await new Promise((r) => setTimeout(r, RETRY_BASE_MS * Math.pow(2, attempt - 1)));
        }
      }
    } else {
      uploaded = await doPost();
    }

    if (mediaCache && hash && uploaded && typeof uploaded === "object") {
      try { mediaCache.setUploadMetadata(accountId, hash, uploaded); } catch {}
    }
    return uploaded;
  }

  function upload(attachments, callback) {
    callback = callback || function () {};
    const uploads = [];
    for (let i = 0; i < attachments.length; i++) {
      uploads.push(uploadSingle(attachments[i], i));
    }

    Promise.all(uploads)
      .then(function (resData) {
        const files = (Array.isArray(resData) ? resData : []).filter(function (file) {
          return file && typeof file === "object" && Object.keys(file).length > 0;
        });
        if (!files.length) {
          return callback({ error: "Upload failed: no attachment metadata received." });
        }
        callback(null, files);
      })
      .catch(function (err) {
        utils.error("uploadAttachment", err);
        return callback(err);
      });
  }

  return function uploadAttachment(attachments, callback) {
    if (!attachments || (utils.getType(attachments) === "Array" && !attachments.length)) {
      throw { error: "Please pass an attachment or an array of attachments." };
    }

    let resolveFunc = function () {};
    let rejectFunc = function () {};
    const returnPromise = new Promise(function (resolve, reject) {
      resolveFunc = resolve;
      rejectFunc = reject;
    });

    if (!callback) {
      callback = function (err, info) {
        if (err) {
          return rejectFunc(err);
        }
        resolveFunc(info);
      };
    }

    if (utils.getType(attachments) !== "Array") attachments = [attachments];

    upload(attachments, (err, info) => {
      if (err) {
        return callback(err);
      }
      callback(null, info);
    });

    return returnPromise;
  };
};
