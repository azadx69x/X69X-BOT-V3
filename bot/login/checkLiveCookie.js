const proxyManager = require('./x69x-Proxy.js');

module.exports = async function (cookie, userAgent) {
        const ua = userAgent || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

        if (!cookie || typeof cookie !== 'string' || cookie.trim() === '' || cookie === 'undefined' || cookie === 'null') {
                return false;
        }

        const cUserMatch = cookie.match(/c_user=(\d+)/);
        const xsMatch = cookie.match(/xs=([^;]+)/);
        if (!cUserMatch || !xsMatch) return false;

        const userId = cUserMatch[1];
        const isChrome = /Chrome\/(\d+)/i.exec(ua);
        const isMobile = /Android|Mobile|iPhone|iPad/i.test(ua);
        const isMac = /Macintosh|Mac OS X/i.test(ua);
        const isLinux = /Linux/i.test(ua) && !isMobile;

        const headers = {
                cookie: cookie,
                "user-agent": ua,
                "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
                "accept-language": "en-US,en;q=0.9",
                "accept-encoding": "gzip, deflate",
                "sec-fetch-dest": "document",
                "sec-fetch-mode": "navigate",
                "sec-fetch-site": "none",
                "sec-fetch-user": "?1",
                "upgrade-insecure-requests": "1",
                "cache-control": "max-age=0"
        };

        if (isChrome && !/Firefox\//i.test(ua)) {
                const major = Number.parseInt(isChrome[1], 10) || 159;
                headers["sec-ch-ua"] = `"Google Chrome";v="${major}", "Not/A)Brand";v="8", "Chromium";v="${major}"`;
                headers["sec-ch-ua-mobile"] = isMobile ? "?1" : "?0";
                headers["sec-ch-ua-platform"] = isMobile
                        ? '"Android"'
                        : isMac
                                ? '"macOS"'
                                : isLinux
                                        ? '"Linux"'
                                        : '"Windows"';
        }

        const endpoints = [
                'https://www.facebook.com/home.php',
                'https://m.facebook.com/home.php'
        ];

        let networkErrorCount = 0;

        for (const url of endpoints) {
                try {
                        const response = await proxyManager.requestWithProxy({
                                url: url,
                                method: "GET",
                                maxRedirects: 5,
                                timeout: 15000,
                                headers: headers
                        });

                        const finalUrl = response.request?.res?.responseUrl || response.request?._redirectable?._currentUrl || '';
                        const data = typeof response.data === 'string' ? response.data : '';

                        if (
                                /\/login(?:\.php|\/|\?|$)/i.test(finalUrl) ||
                                /\/checkpoint(?:\/|\?|$)/i.test(finalUrl) ||
                                data.includes('id="login_form"')
                        ) {
                                return false;
                        }

                        if (
                                data.includes(`c_user=${userId}`) ||
                                data.includes(`"USER_ID":"${userId}"`) ||
                                data.includes('DTSGInitialData') ||
                                data.includes('href="/logout.php')
                        ) {
                                return true;
                        }
                }
                catch (e) {
                        if (e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND' || e.code === 'ETIMEDOUT' || /timeout/i.test(e.message || '')) {
                                networkErrorCount++;
                                continue;
                        }

                        if (e.response) {
                                if (e.response.status === 403 || e.response.status === 401) return false;
                                if (e.response.status === 302 && /login|checkpoint/i.test(e.response.headers?.location || '')) return false;
                        }
                }
        }

        if (networkErrorCount === endpoints.length) return true;

        return false;
};
