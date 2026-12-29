const fs = require("fs");
const path = require("path");
const { createCanvas, registerFont } = require("canvas");

try {
    const fontDir = path.join(__dirname, "assets", "font");
    registerFont(path.join(fontDir, "BeVietnamPro-Bold.ttf"), { family: "CardSans", weight: "bold" });
    registerFont(path.join(fontDir, "BeVietnamPro-SemiBold.ttf"), { family: "CardSans", weight: "600" });
    registerFont(path.join(fontDir, "BeVietnamPro-Regular.ttf"), { family: "CardSans", weight: "normal" });
    registerFont(path.join(fontDir, "Kanit-SemiBoldItalic.ttf"), { family: "CardItalic", weight: "600" });
    registerFont(path.join(fontDir, "NotoSans-Bold.ttf"), { family: "CardFallback", weight: "bold" });
    registerFont(path.join(fontDir, "NotoSans-Regular.ttf"), { family: "CardFallback", weight: "normal" });
} catch (e) {}

function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
}

function cleanCardText(value, fallback = "") {
    if (value === null || value === undefined) return fallback;
    let str = String(value);
    str = str.replace(/[\uD7CF-\uD7D8]/g, (ch) => String(ch.charCodeAt(0) - 0xD7CF));
    const out = [];
    for (const ch of str) {
        const cp = ch.codePointAt(0);
        if (cp >= 0x1D7CE && cp <= 0x1D7D7) out.push(String(cp - 0x1D7CE));
        else if (cp >= 0x1D400 && cp <= 0x1D419) out.push(String.fromCharCode(65 + (cp - 0x1D400)));
        else if (cp >= 0x1D41A && cp <= 0x1D433) out.push(String.fromCharCode(97 + (cp - 0x1D41A)));
        else if (cp >= 0x1D434 && cp <= 0x1D44D) out.push(String.fromCharCode(65 + (cp - 0x1D434)));
        else if (cp >= 0x1D5D4 && cp <= 0x1D5ED) out.push(String.fromCharCode(65 + (cp - 0x1D5D4)));
        else if (cp >= 0x1D5EE && cp <= 0x1D607) out.push(String.fromCharCode(97 + (cp - 0x1D5EE)));
        else if (cp >= 0x1D7EC && cp <= 0x1D7F5) out.push(String(cp - 0x1D7EC));
        else out.push(ch);
    }
    return out.join("").trim() || fallback;
}

function fitText(ctx, text, maxWidth) {
    let str = String(text || "");
    if (ctx.measureText(str).width <= maxWidth) return str;
    while (str.length > 1 && ctx.measureText(str + "...").width > maxWidth) {
        str = str.slice(0, -1);
    }
    return str + "...";
}

function normalizeUsersList(allUsers) {
    if (!allUsers) return [];
    if (Array.isArray(allUsers)) {
        return allUsers.map((u) => ({ userId: String(u?.userID ?? u?.id ?? ""), userData: u })).filter((e) => e.userId);
    }
    return Object.entries(allUsers).map(([userId, userData]) => ({ userId: String(userId), userData }));
}

function drawMetallicSurface(ctx, width, height, d) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, d.gradient[0]);
    grad.addColorStop(0.45, d.gradient[1]);
    grad.addColorStop(0.75, d.gradient[2]);
    grad.addColorStop(1, d.gradient[0]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(width * 0.82, height * 0.16, 20, width * 0.82, height * 0.16, width * 0.65);
    glow.addColorStop(0, d.glow || "rgba(255,255,255,0.18)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    const glow2 = ctx.createRadialGradient(width * 0.15, height * 0.9, 10, width * 0.15, height * 0.9, width * 0.52);
    glow2.addColorStop(0, d.glow2 || "rgba(255,255,255,0.08)");
    glow2.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.strokeStyle = d.lightText ? "rgba(255,255,255,0.032)" : "rgba(0,0,0,0.04)";
    ctx.lineWidth = 1;
    for (let y = 0; y < height; y += 3) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = d.lightText ? "rgba(255,255,255,0.065)" : "rgba(0,0,0,0.06)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.arc(width * 0.94, height * 0.56, 170 + i * 52, Math.PI * 0.65, Math.PI * 1.45);
        ctx.stroke();
    }
    ctx.restore();

    const sheen = ctx.createLinearGradient(0, 0, width * 0.72, height);
    sheen.addColorStop(0, "rgba(255,255,255,0.12)");
    sheen.addColorStop(0.28, "rgba(255,255,255,0.04)");
    sheen.addColorStop(0.5, "rgba(255,255,255,0)");
    sheen.addColorStop(0.75, "rgba(255,255,255,0.05)");
    sheen.addColorStop(1, "rgba(0,0,0,0.16)");
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, width, height);
}

function drawCardRim(ctx, width, height, radius, d) {
    ctx.save();
    roundRectPath(ctx, 2, 2, width - 4, height - 4, radius);
    const rim = ctx.createLinearGradient(0, 0, width, height);
    rim.addColorStop(0, "rgba(255,255,255,0.45)");
    rim.addColorStop(0.5, d.accentColor || "rgba(255,255,255,0.18)");
    rim.addColorStop(1, "rgba(0,0,0,0.45)");
    ctx.strokeStyle = rim;
    ctx.lineWidth = 3;
    ctx.stroke();

    roundRectPath(ctx, 8, 8, width - 16, height - 16, radius - 5);
    ctx.strokeStyle = d.lightText ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.12)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
}

function drawBankEmblem(ctx, x, y, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(19, 0);
    ctx.lineTo(38, 14);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(4, 17, 6, 17);
    ctx.fillRect(16, 17, 6, 17);
    ctx.fillRect(28, 17, 6, 17);
    ctx.fillRect(0, 36, 38, 4);
    ctx.restore();
}

function drawEmvChip(ctx, x, y, w, h, palette) {
    ctx.save();
    roundRectPath(ctx, x + 2, y + 3, w, h, 14);
    ctx.fillStyle = "rgba(0,0,0,0.38)";
    ctx.fill();

    roundRectPath(ctx, x, y, w, h, 14);
    const chipGrad = ctx.createLinearGradient(x, y, x + w, y + h);
    chipGrad.addColorStop(0, palette[0]);
    chipGrad.addColorStop(0.35, palette[1]);
    chipGrad.addColorStop(0.65, palette[2]);
    chipGrad.addColorStop(1, palette[0]);
    ctx.fillStyle = chipGrad;
    ctx.fill();

    ctx.strokeStyle = "rgba(0,0,0,0.48)";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.32)";
    ctx.lineWidth = 1;
    roundRectPath(ctx, x + 2, y + 2, w - 4, h - 4, 12);
    ctx.stroke();

    ctx.strokeStyle = "rgba(35,28,12,0.62)";
    ctx.lineWidth = 2;
    const midY = y + h / 2;
    const leftX = x + w * 0.31;
    const rightX = x + w * 0.69;

    ctx.beginPath();
    ctx.moveTo(x + 2, y + h * 0.30);
    ctx.lineTo(leftX, y + h * 0.30);
    ctx.moveTo(x + 2, y + h * 0.70);
    ctx.lineTo(leftX, y + h * 0.70);
    ctx.moveTo(rightX, y + h * 0.30);
    ctx.lineTo(x + w - 2, y + h * 0.30);
    ctx.moveTo(rightX, y + h * 0.70);
    ctx.lineTo(x + w - 2, y + h * 0.70);
    ctx.moveTo(leftX, y + 2);
    ctx.lineTo(leftX, y + h - 2);
    ctx.moveTo(rightX, y + 2);
    ctx.lineTo(rightX, y + h - 2);
    ctx.moveTo(x + 2, midY);
    ctx.lineTo(leftX, midY);
    ctx.moveTo(rightX, midY);
    ctx.lineTo(x + w - 2, midY);
    ctx.stroke();

    roundRectPath(ctx, leftX + 7, y + h * 0.24, rightX - leftX - 14, h * 0.52, 7);
    ctx.stroke();
    ctx.restore();
}

function drawContactless(ctx, x, y, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i++) {
        const r = 10 + i * 9;
        ctx.beginPath();
        ctx.arc(x, y, r, -0.72, 0.72);
        ctx.stroke();
    }
    ctx.restore();
}

function drawNetworkLogo(ctx, width, y, d) {
    ctx.save();
    const right = width - 64;
    if (d.network === "mastercard") {
        const cy = y + 4;
        const r = 28;
        ctx.fillStyle = "#EB001B";
        ctx.beginPath();
        ctx.arc(right - r - 30, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#F79E1B";
        ctx.beginPath();
        ctx.arc(right - r, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.save();
        ctx.beginPath();
        ctx.arc(right - r - 30, cy, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = "#FF5F00";
        ctx.beginPath();
        ctx.arc(right - r, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.font = "600 13px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.lightText ? "rgba(255,255,255,0.88)" : "rgba(0,0,0,0.75)";
        ctx.textAlign = "center";
        ctx.fillText("mastercard", right - r - 15, cy + r + 18);
    } else if (d.network === "visa") {
        ctx.font = "600 60px CardItalic, CardSans, sans-serif";
        ctx.textAlign = "right";
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillText("VISA", right + 2, y + 20);
        ctx.fillStyle = d.logoColor || "#ffffff";
        ctx.fillText("VISA", right, y + 18);
        ctx.fillStyle = d.accentColor || "#F7B600";
        ctx.beginPath();
        ctx.moveTo(right - 140, y - 24);
        ctx.lineTo(right - 118, y - 24);
        ctx.lineTo(right - 130, y - 12);
        ctx.closePath();
        ctx.fill();
    } else if (d.network === "amex") {
        const bw = 118;
        const bh = 54;
        const bx = right - bw;
        const by = y - 26;
        roundRectPath(ctx, bx, by, bw, bh, 8);
        ctx.fillStyle = "rgba(255,255,255,0.12)";
        ctx.fill();
        ctx.strokeStyle = d.accentColor || "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = "bold 28px CardSans, CardFallback, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = d.logoColor || "#ffffff";
        ctx.fillText("AMEX", bx + bw / 2, by + 37);
    } else {
        ctx.font = "bold 28px CardSans, CardFallback, sans-serif";
        ctx.textAlign = "right";
        ctx.fillStyle = d.logoColor || d.accentColor;
        ctx.fillText(d.logo, right, y + 10);
        ctx.font = "600 12px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.lightText ? "rgba(255,255,255,0.68)" : "rgba(0,0,0,0.58)";
        ctx.fillText("WORLDWIDE", right, y + 30);
    }
    ctx.restore();
}

function drawHologram(ctx, x, y, w, h, colors) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, 10);
    const holo = ctx.createLinearGradient(x, y, x + w, y + h);
    holo.addColorStop(0, colors[0]);
    holo.addColorStop(0.28, "#f8f9fa");
    holo.addColorStop(0.5, colors[1]);
    holo.addColorStop(0.75, "#9ec5fe");
    holo.addColorStop(1, colors[2]);
    ctx.fillStyle = holo;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.clip();
    ctx.strokeStyle = "rgba(255,255,255,0.5)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w * 0.34, h * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w * 0.16, h * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x + w * 0.16, y + h / 2);
    ctx.lineTo(x + w * 0.84, y + h / 2);
    ctx.stroke();
    ctx.restore();
}

function scheduleUnlink(filePath) {
    setTimeout(() => {
        try {
            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
        } catch (e) {}
    }, 30000);
}

module.exports = {
    config: {
        name: "bank",
        version: "0.0.8",
        author: "Azadx69x",
        role: 0,
        shortDescription: "Ultimate Banking System",
        longDescription: "Complete digital banking with realistic ATM cards",
        category: "economy",
        guide: `BANKING COMMANDS:
━━━━━━━━━━━━━━━━━━━
ACCOUNT:
{pn} register - Open account
{pn} balance - Check balance
{pn} account - Account details

ATM CARD:
{pn} card - View ATM card
{pn} card back - View card back
{pn} card designs - All designs
{pn} atmcode - Generate ATM code
{pn} atmwithdraw <code> <amount> - ATM withdraw

TRANSACTIONS:
{pn} deposit <amount> - Add money
{pn} withdraw <amount> - Take money
{pn} send <@user> <amount> - Send money
{pn} transfer <acc#> <amount> - By account

INVESTMENTS:
{pn} fd - Fixed Deposit
{pn} interest - Collect interest

LOANS:
{pn} loan <amount> - Apply loan
{pn} repay <amount> - Repay loan

OTHERS:
{pn} history - Full history
{pn} ministatement - Last 5
{pn} leaderboard - Top 10 rich`
    },

    formatMoney(amount) {
        if (isNaN(amount)) return "0";
        amount = Number(amount);
        const scales = [
            { value: 1e15, suffix: "Q" },
            { value: 1e12, suffix: "T" },
            { value: 1e9, suffix: "B" },
            { value: 1e6, suffix: "M" },
            { value: 1e3, suffix: "k" }
        ];
        for (const scale of scales) {
            if (Math.abs(amount) >= scale.value) {
                const val = amount / scale.value;
                return val % 1 === 0 ? `${val}${scale.suffix}` : `${val.toFixed(2)}${scale.suffix}`;
            }
        }
        return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
    },

    generateCardNumber(design = "visa_platinum") {
        let prefix = "4";
        if (design.includes("mastercard")) prefix = "5";
        else if (design === "american_express") prefix = "37";
        else if (Math.random() > 0.5) prefix = "5";

        let num = prefix;
        while (num.length < 16) {
            num += Math.floor(Math.random() * 10);
        }
        return num.slice(0, 16).match(/.{1,4}/g).join(" ");
    },

    generateCVV() {
        return String(Math.floor(100 + Math.random() * 900));
    },

    generatePIN() {
        return String(Math.floor(1000 + Math.random() * 9000));
    },

    generateATMCode() {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let code = "";
        for (let i = 0; i < 8; i++) {
            code += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return code;
    },

    generateAccountNumber() {
        const num1 = Math.floor(10000000 + Math.random() * 90000000);
        const num2 = Math.floor(1000 + Math.random() * 9000);
        return `GB${num1}${num2}`;
    },

    getExpiry() {
        const now = new Date();
        const month = String(now.getMonth() + 1).padStart(2, "0");
        const year = String(now.getFullYear() + 4).slice(-2);
        return `${month}/${year}`;
    },

    nowISO() {
        return new Date().toISOString();
    },

    calculateInterest(amount, days) {
        return amount * 0.05 * (days / 365);
    },

    calculateLoanInterest(amount, days) {
        return amount * 0.12 * (days / 365);
    },

    calculateCreditScore(transactions, balance, loanHistory) {
        let score = 500;
        score += Math.min((transactions?.length || 0) * 5, 200);
        score += Math.min(Math.floor((balance || 0) / 10000) * 2, 200);
        if (loanHistory) {
            if (loanHistory.repaidOnTime) score += 100;
            if (loanHistory.defaulted) score -= 200;
        }
        return Math.min(Math.max(score, 300), 850);
    },

    ensureCard(bank, design) {
        if (!bank.card) {
            bank.card = {
                number: this.generateCardNumber(design || bank.cardDesign || "visa_platinum"),
                cvv: this.generateCVV(),
                pin: this.generatePIN(),
                expiry: this.getExpiry()
            };
            return true;
        }
        let changed = false;
        const cleanedNum = cleanCardText(bank.card.number).replace(/\D/g, "");
        const formattedNum = cleanedNum.length === 16
            ? cleanedNum.match(/.{1,4}/g).join(" ")
            : this.generateCardNumber(design || bank.cardDesign || "visa_platinum");
        if (formattedNum !== bank.card.number) {
            bank.card.number = formattedNum;
            changed = true;
        }
        const cleanedCvv = cleanCardText(bank.card.cvv).replace(/\D/g, "");
        if (cleanedCvv.length !== 3) {
            bank.card.cvv = this.generateCVV();
            changed = true;
        } else if (cleanedCvv !== bank.card.cvv) {
            bank.card.cvv = cleanedCvv;
            changed = true;
        }
        const cleanedPin = cleanCardText(bank.card.pin).replace(/\D/g, "");
        if (cleanedPin.length !== 4) {
            bank.card.pin = this.generatePIN();
            changed = true;
        } else if (cleanedPin !== bank.card.pin) {
            bank.card.pin = cleanedPin;
            changed = true;
        }
        const cleanedExp = cleanCardText(bank.card.expiry).replace(/[^\d/]/g, "");
        if (!/^\d{2}\/\d{2}$/.test(cleanedExp)) {
            bank.card.expiry = this.getExpiry();
            changed = true;
        } else if (cleanedExp !== bank.card.expiry) {
            bank.card.expiry = cleanedExp;
            changed = true;
        }
        return changed;
    },

    cardDesigns: {
        visa_platinum: {
            name: "VISA PLATINUM",
            gradient: ["#0c162d", "#162950", "#1f3c6e"],
            glow: "rgba(96,165,250,0.24)",
            glow2: "rgba(212,175,55,0.14)",
            chipPalette: ["#b99335", "#f0d47e", "#d4af37"],
            hologramColors: ["#a8b8d0", "#c9d6e8", "#7c8ea8"],
            textColor: "#f8fafc",
            mutedColor: "rgba(226,232,240,0.68)",
            accentColor: "#d4af37",
            logo: "VISA",
            logoColor: "#ffffff",
            network: "visa",
            type: "PLATINUM",
            lightText: true
        },
        mastercard_black: {
            name: "MASTERCARD BLACK",
            gradient: ["#0a0a0c", "#1c1d22", "#2b2c34"],
            glow: "rgba(255,255,255,0.13)",
            glow2: "rgba(247,158,27,0.12)",
            chipPalette: ["#9ca3af", "#e5e7eb", "#b8bcc4"],
            hologramColors: ["#9ca3af", "#d1d5db", "#6b7280"],
            textColor: "#f9fafb",
            mutedColor: "rgba(209,213,219,0.65)",
            accentColor: "#e5c158",
            logo: "MASTERCARD",
            logoColor: "#ff5f00",
            network: "mastercard",
            type: "WORLD ELITE",
            lightText: true
        },
        american_express: {
            name: "AMERICAN EXPRESS",
            gradient: ["#06224a", "#0b3b7d", "#1151a3"],
            glow: "rgba(125,211,252,0.24)",
            glow2: "rgba(255,255,255,0.08)",
            chipPalette: ["#a7b0bb", "#e6ebf0", "#c2c9d1"],
            hologramColors: ["#94a3b8", "#cbd5e1", "#64748b"],
            textColor: "#ffffff",
            mutedColor: "rgba(219,234,254,0.72)",
            accentColor: "#cbd5e1",
            logo: "AMEX",
            logoColor: "#ffffff",
            network: "amex",
            type: "CENTURION",
            lightText: true
        },
        gold_elite: {
            name: "ELITE GOLD",
            gradient: ["#9c7224", "#d4a843", "#ecc86a"],
            glow: "rgba(255,250,210,0.42)",
            glow2: "rgba(120,76,12,0.18)",
            chipPalette: ["#b58d2e", "#f7e094", "#cfa53f"],
            hologramColors: ["#e5c158", "#f7e094", "#b8860b"],
            textColor: "#1b1407",
            mutedColor: "rgba(27,20,7,0.68)",
            accentColor: "#3b2c0d",
            logo: "ELITE",
            logoColor: "#1b1407",
            network: "premium",
            type: "GOLD EDITION",
            lightText: false
        },
        signature_visa: {
            name: "VISA SIGNATURE",
            gradient: ["#130f26", "#231a47", "#362568"],
            glow: "rgba(192,132,252,0.24)",
            glow2: "rgba(212,175,55,0.14)",
            chipPalette: ["#b99335", "#f0d47e", "#d4af37"],
            hologramColors: ["#c4b5fd", "#e9d5ff", "#a78bfa"],
            textColor: "#faf5ff",
            mutedColor: "rgba(233,213,255,0.68)",
            accentColor: "#d4af37",
            logo: "VISA",
            logoColor: "#ffffff",
            network: "visa",
            type: "SIGNATURE",
            lightText: true
        },
        world_mastercard: {
            name: "WORLD MASTERCARD",
            gradient: ["#101c42", "#1e3270", "#294696"],
            glow: "rgba(147,197,253,0.24)",
            glow2: "rgba(247,158,27,0.14)",
            chipPalette: ["#9ca3af", "#e5e7eb", "#b8bcc4"],
            hologramColors: ["#93c5fd", "#dbeafe", "#60a5fa"],
            textColor: "#f8fafc",
            mutedColor: "rgba(219,234,254,0.68)",
            accentColor: "#f7b600",
            logo: "MASTERCARD",
            logoColor: "#ffffff",
            network: "mastercard",
            type: "WORLD ELITE",
            lightText: true
        },
        titanium: {
            name: "TITANIUM",
            gradient: ["#24292e", "#3b434b", "#545f69"],
            glow: "rgba(103,232,249,0.20)",
            glow2: "rgba(255,255,255,0.08)",
            chipPalette: ["#9ca3af", "#e5e7eb", "#b8bcc4"],
            hologramColors: ["#67e8f9", "#cffafe", "#22d3ee"],
            textColor: "#f8fafc",
            mutedColor: "rgba(226,232,240,0.68)",
            accentColor: "#22d3ee",
            logo: "TITANIUM",
            logoColor: "#67e8f9",
            network: "premium",
            type: "METAL EDITION",
            lightText: true
        },
        infinite: {
            name: "INFINITE",
            gradient: ["#070709", "#151519", "#24242b"],
            glow: "rgba(212,175,55,0.22)",
            glow2: "rgba(255,255,255,0.08)",
            chipPalette: ["#b99335", "#f0d47e", "#d4af37"],
            hologramColors: ["#d4af37", "#f3e5ab", "#a67c00"],
            textColor: "#fafafa",
            mutedColor: "rgba(228,228,231,0.65)",
            accentColor: "#d4af37",
            logo: "INFINITE",
            logoColor: "#d4af37",
            network: "premium",
            type: "BLACK EDITION",
            lightText: true
        }
    },

    async createCardFront(card, username, balance, transactions = [], design = "visa_platinum", creditScore = 700) {
        const width = 1024;
        const height = 646;
        const radius = 42;
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext("2d");
        const d = this.cardDesigns[design] || this.cardDesigns.visa_platinum;

        const cardNumber = cleanCardText(card.number, "4000 0000 0000 0000");
        const expiry = cleanCardText(card.expiry, "01/30");
        const holder = cleanCardText(username, "CARD HOLDER").toUpperCase();
        const balText = `${this.formatMoney(balance)} BDT`;
        const csText = String(Math.round(Number(creditScore) || 500));

        ctx.save();
        roundRectPath(ctx, 0, 0, width, height, radius);
        ctx.clip();

        drawMetallicSurface(ctx, width, height, d);

        drawBankEmblem(ctx, 64, 58, d.accentColor);
        ctx.textAlign = "left";
        ctx.font = "bold 32px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.lightText ? "rgba(0,0,0,0.35)" : "rgba(255,255,255,0.35)";
        ctx.fillText("ULTIMATE BANK", 118, 86);
        ctx.fillStyle = d.textColor;
        ctx.fillText("ULTIMATE BANK", 116, 84);
        ctx.font = "600 13px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.mutedColor;
        ctx.fillText("PRIVATE DIGITAL BANKING", 118, 108);

        drawNetworkLogo(ctx, width, 86, d);

        drawEmvChip(ctx, 68, 198, 118, 88, d.chipPalette);
        drawContactless(ctx, 214, 242, d.lightText ? "rgba(255,255,255,0.72)" : "rgba(27,20,7,0.62)");

        roundRectPath(ctx, width - 252, 212, 188, 36, 18);
        ctx.fillStyle = d.lightText ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.10)";
        ctx.fill();
        ctx.strokeStyle = d.accentColor;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.font = "600 14px CardSans, CardFallback, sans-serif";
        ctx.textAlign = "center";
        ctx.fillStyle = d.accentColor;
        ctx.fillText(d.type, width - 158, 235);

        ctx.textAlign = "left";
        ctx.font = "bold 46px 'Liberation Mono', 'DejaVu Sans Mono', monospace";
        ctx.fillStyle = d.lightText ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.42)";
        ctx.fillText(cardNumber, 70, 386);
        ctx.fillStyle = d.textColor;
        ctx.fillText(cardNumber, 68, 383);

        ctx.font = "600 12px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.mutedColor;
        ctx.fillText("VALID", 68, 444);
        ctx.fillText("THRU", 68, 459);
        ctx.font = "bold 26px 'Liberation Mono', 'DejaVu Sans Mono', monospace";
        ctx.fillStyle = d.textColor;
        ctx.fillText(expiry, 128, 458);

        ctx.font = "600 12px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.mutedColor;
        ctx.fillText("CREDIT SCORE", 285, 444);
        ctx.fillText("RATING", 285, 459);
        ctx.font = "bold 26px 'Liberation Mono', 'DejaVu Sans Mono', monospace";
        ctx.fillStyle = d.accentColor;
        ctx.fillText(csText, 402, 458);

        const pillX = width - 310;
        const pillY = 424;
        const pillW = 246;
        const pillH = 54;
        roundRectPath(ctx, pillX, pillY, pillW, pillH, 14);
        ctx.fillStyle = d.lightText ? "rgba(0,0,0,0.34)" : "rgba(255,250,235,0.42)";
        ctx.fill();
        ctx.strokeStyle = d.lightText ? "rgba(255,255,255,0.16)" : "rgba(59,44,13,0.22)";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.font = "600 11px CardSans, CardFallback, sans-serif";
        ctx.textAlign = "right";
        ctx.fillStyle = d.mutedColor;
        ctx.fillText("AVAILABLE BALANCE", pillX + pillW - 18, pillY + 20);
        ctx.font = "bold 22px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.textColor;
        ctx.fillText(balText, pillX + pillW - 18, pillY + 44);

        ctx.textAlign = "left";
        ctx.font = "600 12px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.mutedColor;
        ctx.fillText("CARD HOLDER", 68, 520);
        ctx.font = "bold 29px CardSans, CardFallback, sans-serif";
        const displayHolder = fitText(ctx, holder, 560);
        ctx.fillStyle = d.lightText ? "rgba(0,0,0,0.38)" : "rgba(255,255,255,0.35)";
        ctx.fillText(displayHolder, 70, 562);
        ctx.fillStyle = d.textColor;
        ctx.fillText(displayHolder, 68, 560);

        ctx.font = "600 12px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = d.mutedColor;
        ctx.textAlign = "left";
        ctx.fillText("DEBIT  •  MULTI-CURRENCY  •  BDT", 68, 602);
        ctx.textAlign = "right";
        ctx.fillText("ULTIMATE BANK LTD.", width - 64, 602);

        ctx.restore();
        drawCardRim(ctx, width, height, radius, d);

        const outputDir = path.join(__dirname, "cache");
        fs.mkdirSync(outputDir, { recursive: true });
        const filePath = path.join(outputDir, `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_card_front.png`);
        fs.writeFileSync(filePath, canvas.toBuffer("image/png"));
        return filePath;
    },

    async createCardBack(card, username, design = "visa_platinum", accountNumber = "") {
        const width = 1024;
        const height = 646;
        const radius = 42;
        const canvas = createCanvas(width, height);
        const ctx = canvas.getContext("2d");
        const d = this.cardDesigns[design] || this.cardDesigns.visa_platinum;

        const backPalette = {
            ...d,
            gradient: d.lightText ? d.gradient : ["#231c0e", "#352913", "#1d170b"],
            lightText: true,
            textColor: "#f8fafc",
            mutedColor: "rgba(226,232,240,0.68)",
            accentColor: d.lightText ? d.accentColor : "#d4af37"
        };

        const cardNumber = cleanCardText(card.number, "4000 0000 0000 0000");
        const cvv = cleanCardText(card.cvv, "000");
        const expiry = cleanCardText(card.expiry, "01/30");
        const last4 = cardNumber.replace(/\D/g, "").slice(-4) || "0000";
        const holder = cleanCardText(username, "CARD HOLDER");
        const acc = cleanCardText(accountNumber, "");

        ctx.save();
        roundRectPath(ctx, 0, 0, width, height, radius);
        ctx.clip();

        drawMetallicSurface(ctx, width, height, backPalette);

        ctx.font = "600 13px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = "rgba(226,232,240,0.72)";
        ctx.textAlign = "left";
        ctx.fillText("24/7 CUSTOMER SERVICE: +880 1234-567890", 64, 50);
        ctx.textAlign = "right";
        ctx.fillText("www.ultimatebank.com", width - 64, 50);

        const stripeGrad = ctx.createLinearGradient(0, 74, 0, 182);
        stripeGrad.addColorStop(0, "#050507");
        stripeGrad.addColorStop(0.5, "#191b20");
        stripeGrad.addColorStop(1, "#07070a");
        ctx.fillStyle = stripeGrad;
        ctx.fillRect(0, 74, width, 108);

        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.fillRect(0, 88, width, 3);
        ctx.fillRect(0, 166, width, 2);

        ctx.font = "600 11px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = "rgba(226,232,240,0.68)";
        ctx.textAlign = "left";
        ctx.fillText("AUTHORIZED SIGNATURE", 68, 232);
        ctx.textAlign = "center";
        ctx.fillText("CVV2 / CVC", 742, 232);

        const sigX = 68;
        const sigY = 244;
        const sigW = 588;
        const sigH = 84;
        roundRectPath(ctx, sigX, sigY, sigW, sigH, 8);
        const sigGrad = ctx.createLinearGradient(sigX, sigY, sigX + sigW, sigY + sigH);
        sigGrad.addColorStop(0, "#f3f4f6");
        sigGrad.addColorStop(1, "#e5e7eb");
        ctx.fillStyle = sigGrad;
        ctx.fill();

        ctx.save();
        roundRectPath(ctx, sigX, sigY, sigW, sigH, 8);
        ctx.clip();
        ctx.strokeStyle = "rgba(148,163,184,0.35)";
        ctx.lineWidth = 1;
        for (let sx = sigX - 80; sx < sigX + sigW + 80; sx += 16) {
            ctx.beginPath();
            ctx.moveTo(sx, sigY);
            ctx.lineTo(sx + 60, sigY + sigH);
            ctx.stroke();
        }
        ctx.font = "600 32px CardItalic, CardSans, sans-serif";
        ctx.fillStyle = "#1e293b";
        ctx.textAlign = "left";
        ctx.fillText(fitText(ctx, holder, sigW - 60), sigX + 24, sigY + 54);
        ctx.restore();

        const cvvX = 674;
        const cvvY = 244;
        const cvvW = 136;
        const cvvH = 84;
        roundRectPath(ctx, cvvX, cvvY, cvvW, cvvH, 8);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.strokeStyle = backPalette.accentColor;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.font = "bold 34px 'Liberation Mono', 'DejaVu Sans Mono', monospace";
        ctx.fillStyle = "#0f172a";
        ctx.textAlign = "center";
        ctx.fillText(cvv, cvvX + cvvW / 2, cvvY + 54);

        drawHologram(ctx, 838, 246, 122, 80, d.hologramColors);

        ctx.font = "600 11px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = "rgba(226,232,240,0.60)";
        ctx.textAlign = "left";
        ctx.fillText("NOT VALID UNLESS SIGNED", 68, 352);

        ctx.font = "bold 24px 'Liberation Mono', 'DejaVu Sans Mono', monospace";
        ctx.fillStyle = "#f8fafc";
        ctx.fillText(`****  ****  ****  ${last4}`, 68, 418);

        ctx.font = "600 13px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = "rgba(226,232,240,0.70)";
        ctx.fillText(`VALID THRU: ${expiry}`, 68, 456);
        if (acc) ctx.fillText(`ACCOUNT: ${acc}`, 270, 456);

        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(68, 502);
        ctx.lineTo(width - 64, 502);
        ctx.stroke();

        ctx.font = "normal 13px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = "rgba(203,213,225,0.66)";
        ctx.fillText("This card is the property of Ultimate Bank Ltd. and must be returned upon request.", 68, 534);
        ctx.fillText("If found, please return to the nearest Ultimate Bank branch.  •  Dhaka, Bangladesh", 68, 556);
        ctx.font = "bold 14px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = backPalette.accentColor;
        ctx.fillText("ULTIMATE BANK LTD.", 68, 594);

        ctx.textAlign = "right";
        ctx.font = "600 18px CardSans, CardFallback, sans-serif";
        ctx.fillStyle = "rgba(248,250,252,0.85)";
        ctx.fillText(d.name, width - 64, 594);

        ctx.restore();
        drawCardRim(ctx, width, height, radius, backPalette);

        const outputDir = path.join(__dirname, "cache");
        fs.mkdirSync(outputDir, { recursive: true });
        const filePath = path.join(outputDir, `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_card_back.png`);
        fs.writeFileSync(filePath, canvas.toBuffer("image/png"));
        return filePath;
    },

    async onStart({ message, args, usersData, event }) {
        const uid = event.senderID;
        const action = args[0]?.toLowerCase();
        const data = await usersData.get(uid);

        if (!data.data) data.data = {};
        if (!data.data.bank) {
            data.data.bank = {
                balance: 0,
                registered: false,
                card: null,
                transactions: [],
                accountNumber: this.generateAccountNumber(),
                createdAt: null,
                savings: 0,
                atmCodes: [],
                loan: {
                    amount: 0,
                    takenAt: null,
                    dueDate: null,
                    interest: 0
                },
                fixedDeposits: [],
                creditScore: 500,
                lastInterestClaim: null,
                accountType: "Standard",
                dailyLimit: 100000,
                usedToday: 0,
                lastReset: new Date().setHours(0, 0, 0, 0),
                cardDesign: "visa_platinum"
            };
        }

        const bank = data.data.bank;

        const cleanedAcc = cleanCardText(bank.accountNumber);
        if (!/^GB\d{12}$/.test(cleanedAcc)) {
            bank.accountNumber = this.generateAccountNumber();
        } else {
            bank.accountNumber = cleanedAcc;
        }

        const today = new Date().setHours(0, 0, 0, 0);
        if (!bank.lastReset || bank.lastReset < today) {
            bank.usedToday = 0;
            bank.lastReset = today;
        }

        if (bank.balance >= 10000000) bank.accountType = "Platinum";
        else if (bank.balance >= 5000000) bank.accountType = "Gold";
        else if (bank.balance >= 1000000) bank.accountType = "Premium";
        else bank.accountType = "Standard";

        if (!Array.isArray(bank.transactions)) bank.transactions = [];
        bank.creditScore = this.calculateCreditScore(bank.transactions, bank.balance, bank.loan);

        if (action === "card" && args[1]?.toLowerCase() === "designs") {
            let designsText = "💳 AVAILABLE CARD DESIGNS\n━━━━━━━━━━━━━━━━━━━\n\n";
            Object.keys(this.cardDesigns).forEach((key, index) => {
                const d = this.cardDesigns[key];
                designsText += `${index + 1}. ${d.name}\n`;
                designsText += `   Type: ${d.type}\n`;
                designsText += `   Network: ${d.network.toUpperCase()}\n`;
                designsText += `   Use: bank card ${key}\n\n`;
            });
            designsText += "━━━━━━━━━━━━━━━━━━━\nExample: bank card visa_platinum";
            return message.reply(designsText);
        }

        if (action === "register") {
            if (bank.registered) return message.reply("⚠️ You already have a bank account.");

            bank.registered = true;
            bank.balance = 1000;
            bank.createdAt = this.nowISO();
            bank.transactions.push({
                type: "received",
                amount: 1000,
                from: "Welcome Bonus",
                time: Date.now()
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ REGISTRATION SUCCESSFUL!
━━━━━━━━━━━━━━━━━━━
🏦 Ultimate Digital Bank
📈 Account: ${bank.accountNumber}
💰 Welcome Bonus: 1,000 BDT
📅 Opened: ${new Date(bank.createdAt).toLocaleDateString()}
💳 Type: ${bank.accountType}

Use: bank card
Use: bank card designs`
            );
        }

        if (!bank.registered) {
            return message.reply("❌ You don't have a bank account.\nUse: bank register");
        }

        if (action === "balance") {
            return message.reply(
`💰 BALANCE INFO
━━━━━━━━━━━━━━━━━━━
💳 Account: ${bank.accountNumber}
💴 Balance: ${this.formatMoney(bank.balance)} BDT
🏦 Account Type: ${bank.accountType}
📊 Credit Score: ${bank.creditScore}
💎 Savings: ${this.formatMoney(bank.savings || 0)} BDT
━━━━━━━━━━━━━━━━━━━`
            );
        }

        if (action === "atmcode") {
            const newCode = this.generateATMCode();
            const expiryTime = Date.now() + 24 * 60 * 60 * 1000;
            const maxAmount = Math.max(0, Math.min(bank.balance, bank.dailyLimit - bank.usedToday));

            if (!bank.atmCodes) bank.atmCodes = [];
            bank.atmCodes.push({
                code: newCode,
                createdAt: Date.now(),
                expiresAt: expiryTime,
                used: false,
                maxAmount
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`🏧 ATM CODE GENERATED
━━━━━━━━━━━━━━━━━━━
🔐 Code: ${newCode}
⏰ Expires: ${new Date(expiryTime).toLocaleString()}
💰 Max Amount: ${this.formatMoney(maxAmount)} BDT
📊 Daily Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT

📌 Use: bank atmwithdraw ${newCode} <amount>
⚠️ Expires in 24h | One time use`
            );
        }

        if (action === "atmwithdraw") {
            const code = args[1]?.toUpperCase();
            const amount = parseFloat(args[2]);

            if (!code) return message.reply("❌ Provide ATM code.\nUsage: bank atmwithdraw <code> <amount>");
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Valid amount required.");

            let foundUser = null;
            let foundCode = null;
            let foundUserId = null;

            const users = normalizeUsersList(await usersData.getAll());
            for (const { userId, userData } of users) {
                const codes = userData?.data?.bank?.atmCodes;
                if (!Array.isArray(codes)) continue;
                const atmCode = codes.find((c) => cleanCardText(c.code).toUpperCase() === code && !c.used && c.expiresAt > Date.now());
                if (atmCode) {
                    foundUser = userData;
                    foundCode = atmCode;
                    foundUserId = userId;
                    break;
                }
            }

            if (!foundCode) return message.reply("❌ Invalid/expired ATM code.");
            if (amount > foundCode.maxAmount) return message.reply(`❌ Max allowed: ${this.formatMoney(foundCode.maxAmount)} BDT`);
            if (amount > foundUser.data.bank.balance) return message.reply("❌ Insufficient balance in source account.");

            foundUser.data.bank.balance -= amount;
            foundCode.used = true;
            foundCode.usedAt = Date.now();
            foundCode.usedBy = uid;

            bank.balance += amount;
            bank.usedToday += amount;

            foundUser.data.bank.transactions.push({
                type: "sent",
                amount,
                to: data.name || "ATM User",
                time: Date.now(),
                method: "ATM Code",
                balance: foundUser.data.bank.balance
            });

            bank.transactions.push({
                type: "received",
                amount,
                from: foundUser.name || "ATM Sender",
                time: Date.now(),
                method: "ATM Code",
                balance: bank.balance
            });

            await usersData.set(foundUserId, { data: foundUser.data });
            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ ATM WITHDRAWAL SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 Amount: ${this.formatMoney(amount)} BDT
👤 From: ${foundUser.name || "User"}
💳 Your Bal: ${this.formatMoney(bank.balance)} BDT
📊 Daily Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`
            );
        }

        if (action === "card") {
            const sub = args[1]?.toLowerCase();

            if (sub === "back") {
                const changed = this.ensureCard(bank, bank.cardDesign);
                if (changed) await usersData.set(uid, { data: data.data });

                const designKey = bank.cardDesign || "visa_platinum";
                const image = await this.createCardBack(bank.card, data.name || "User", designKey, bank.accountNumber);
                scheduleUnlink(image);

                return message.reply({
                    body:
`💳 CARD BACK SIDE
━━━━━━━━━━━━━━━━━━━
🔐 CVV: ${bank.card.cvv}
📅 Exp: ${bank.card.expiry}
📋 Sign and keep safe`,
                    attachment: fs.createReadStream(image)
                });
            }

            if (sub && this.cardDesigns[sub]) {
                bank.cardDesign = sub;
                this.ensureCard(bank, sub);
                await usersData.set(uid, { data: data.data });
                return message.reply(`✅ Card design changed to: ${this.cardDesigns[sub].name}`);
            }

            const chosenDesign = (sub && this.cardDesigns[sub]) ? sub : (bank.cardDesign || "visa_platinum");
            const changed = this.ensureCard(bank, chosenDesign);
            if (changed) await usersData.set(uid, { data: data.data });

            const image = await this.createCardFront(
                bank.card,
                data.name || "User",
                bank.balance,
                bank.transactions,
                chosenDesign,
                bank.creditScore
            );
            scheduleUnlink(image);

            return message.reply({
                body:
`💳 Your ATM Card
━━━━━━━━━━━━━━━━━━━
💳 Card: ${bank.card.number}
📅 Exp: ${bank.card.expiry}
🔐 PIN: ${bank.card.pin}
📊 CS: ${bank.creditScore}
💰 Bal: ${this.formatMoney(bank.balance)} BDT
━━━━━━━━━━━━━━━━━━━
🎨 Design: ${this.cardDesigns[chosenDesign]?.name || "VISA PLATINUM"}
📱 Use: bank card back
🎯 Use: bank card designs`,
                attachment: fs.createReadStream(image)
            });
        }

        if (action === "loan") {
            const amount = parseFloat(args[1]);
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Valid amount required.");
            if (bank.creditScore < 600) {
                return message.reply(`❌ Loan rejected! Your credit score (${bank.creditScore}) is too low. Min 600 required.`);
            }

            let maxLoan = bank.balance * 2;
            if (bank.creditScore >= 750) maxLoan = bank.balance * 5;
            else if (bank.creditScore >= 700) maxLoan = bank.balance * 3;

            if (amount > maxLoan) return message.reply(`❌ Max loan amount: ${this.formatMoney(maxLoan)} BDT`);
            if (bank.loan && bank.loan.amount > 0) {
                return message.reply(`❌ You have an existing loan of ${this.formatMoney(bank.loan.amount)} BDT`);
            }

            const dueDate = new Date();
            dueDate.setMonth(dueDate.getMonth() + 6);

            bank.loan = {
                amount,
                takenAt: Date.now(),
                dueDate: dueDate.getTime(),
                interest: this.calculateLoanInterest(amount, 180),
                repaid: false
            };

            bank.balance += amount;
            bank.transactions.push({
                type: "received",
                amount,
                from: "Bank Loan",
                time: Date.now(),
                method: "Loan Disbursement",
                balance: bank.balance
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ LOAN APPROVED!
━━━━━━━━━━━━━━━━━━━
💰 Amount: ${this.formatMoney(amount)} BDT
📊 Interest: ${this.formatMoney(bank.loan.interest)} BDT (12%)
📅 Due Date: ${dueDate.toLocaleDateString()}
💳 New Bal: ${this.formatMoney(bank.balance)} BDT
📈 Credit Score: ${bank.creditScore}

Use: bank repay <amount>`
            );
        }

        if (action === "repay") {
            const amount = parseFloat(args[1]);
            if (!bank.loan || bank.loan.amount <= 0) return message.reply("❌ You have no active loan.");
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Valid amount required.");

            const totalDue = bank.loan.amount + (bank.loan.interest || 0);
            if (amount > bank.balance) return message.reply(`❌ Insufficient balance. Need: ${this.formatMoney(amount)} BDT`);
            if (amount > totalDue) return message.reply(`❌ You only owe ${this.formatMoney(totalDue)} BDT`);

            bank.balance -= amount;
            let remaining = amount;
            const interestPaid = Math.min(remaining, bank.loan.interest || 0);
            bank.loan.interest = Math.max(0, (bank.loan.interest || 0) - interestPaid);
            remaining -= interestPaid;
            bank.loan.amount = Math.max(0, bank.loan.amount - remaining);

            if (bank.loan.amount <= 0.01 && bank.loan.interest <= 0.01) {
                bank.loan = { amount: 0, takenAt: null, dueDate: null, interest: 0 };
            }

            bank.transactions.push({
                type: "sent",
                amount,
                to: "Loan Repayment",
                time: Date.now(),
                method: "Loan Repayment",
                balance: bank.balance
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ LOAN REPAYMENT SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 Paid: ${this.formatMoney(amount)} BDT
💳 Remaining: ${this.formatMoney(bank.loan.amount + (bank.loan.interest || 0))} BDT
📊 New Bal: ${this.formatMoney(bank.balance)} BDT`
            );
        }

        if (action === "fd") {
            const subAction = args[1]?.toLowerCase();

            if (subAction === "create") {
                const amount = parseFloat(args[2]);
                if (isNaN(amount) || amount <= 0) return message.reply("❌ Valid amount required.");
                if (amount > bank.balance) return message.reply(`❌ Insufficient balance. Need: ${this.formatMoney(amount)} BDT`);

                const maturityDate = new Date();
                maturityDate.setMonth(maturityDate.getMonth() + 3);

                const fd = {
                    amount,
                    createdAt: Date.now(),
                    maturityDate: maturityDate.getTime(),
                    interestRate: 0.05,
                    interest: this.calculateInterest(amount, 90),
                    withdrawn: false
                };

                if (!bank.fixedDeposits) bank.fixedDeposits = [];
                bank.fixedDeposits.push(fd);
                bank.balance -= amount;

                bank.transactions.push({
                    type: "sent",
                    amount,
                    to: "Fixed Deposit",
                    time: Date.now(),
                    method: "FD Creation",
                    balance: bank.balance
                });

                await usersData.set(uid, { data: data.data });

                return message.reply(
`✅ FIXED DEPOSIT CREATED!
━━━━━━━━━━━━━━━━━━━
💰 Amount: ${this.formatMoney(amount)} BDT
📈 Interest: ${this.formatMoney(fd.interest)} BDT (5%)
📅 Maturity: ${maturityDate.toLocaleDateString()}
💰 Maturity Value: ${this.formatMoney(amount + fd.interest)} BDT

Use: bank fd withdraw`
                );
            }

            if (subAction === "withdraw") {
                if (!bank.fixedDeposits || bank.fixedDeposits.length === 0) {
                    return message.reply("❌ You have no FD.");
                }

                let totalWithdrawn = 0;
                const now = Date.now();
                bank.fixedDeposits = bank.fixedDeposits.filter((fd) => {
                    if (fd.withdrawn) return false;
                    if (now >= fd.maturityDate) {
                        const maturityValue = fd.amount + fd.interest;
                        bank.balance += maturityValue;
                        totalWithdrawn += maturityValue;
                        bank.transactions.push({
                            type: "received",
                            amount: maturityValue,
                            from: "FD Maturity",
                            time: now,
                            method: "FD Withdrawal",
                            balance: bank.balance
                        });
                        return false;
                    }
                    return true;
                });

                if (totalWithdrawn === 0) return message.reply("❌ No FD has matured yet.");
                await usersData.set(uid, { data: data.data });

                return message.reply(
`✅ FD WITHDRAWAL SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 Total Received: ${this.formatMoney(totalWithdrawn)} BDT
💳 New Balance: ${this.formatMoney(bank.balance)} BDT`
                );
            }

            let fdText = "🏦 FIXED DEPOSITS\n━━━━━━━━━━━━━━━━━━━\n";
            if (!bank.fixedDeposits || bank.fixedDeposits.length === 0) {
                fdText += "No active FD.\n";
            } else {
                bank.fixedDeposits.forEach((fd, i) => {
                    const status = fd.maturityDate > Date.now() ? "⏳ Active" : "✅ Matured";
                    fdText += `${i + 1}. ${status}\n`;
                    fdText += `   💰 ${this.formatMoney(fd.amount)} BDT\n`;
                    fdText += `   📈 +${this.formatMoney(fd.interest)} BDT\n`;
                    fdText += `   📅 ${new Date(fd.maturityDate).toLocaleDateString()}\n\n`;
                });
            }
            fdText += "━━━━━━━━━━━━━━━━━━━\nUse: bank fd create <amount>\nUse: bank fd withdraw";
            return message.reply(fdText);
        }

        if (action === "interest") {
            const now = Date.now();
            const lastClaim = bank.lastInterestClaim || (bank.createdAt ? new Date(bank.createdAt).getTime() : 0);

            if (lastClaim && now - lastClaim < 24 * 60 * 60 * 1000) {
                const timeLeft = 24 * 60 * 60 * 1000 - (now - lastClaim);
                const hoursLeft = Math.ceil(timeLeft / (60 * 60 * 1000));
                return message.reply(`⏳ Interest available in ${hoursLeft} hours.`);
            }

            const savingsInterest = (bank.savings || 0) * 0.02;
            const balanceInterest = bank.balance * 0.01;
            const totalInterest = savingsInterest + balanceInterest;

            if (totalInterest < 1) return message.reply("❌ Insufficient balance for interest.");

            bank.balance += totalInterest;
            bank.lastInterestClaim = now;

            bank.transactions.push({
                type: "received",
                amount: totalInterest,
                from: "Interest Payment",
                time: now,
                method: "Daily Interest",
                balance: bank.balance
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ INTEREST COLLECTED!
━━━━━━━━━━━━━━━━━━━
💰 Savings Int: ${this.formatMoney(savingsInterest)} BDT
💰 Balance Int: ${this.formatMoney(balanceInterest)} BDT
💳 Total: ${this.formatMoney(totalInterest)} BDT
📊 New Bal: ${this.formatMoney(bank.balance)} BDT

Next in 24 hours`
            );
        }

        if (action === "transfer") {
            const targetAccount = args[1]?.toUpperCase();
            const amount = parseFloat(args[2]);

            if (!targetAccount) return message.reply("❌ Provide account number.");
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Valid amount required.");
            if (amount > bank.balance) return message.reply("❌ Insufficient balance.");
            if (amount > bank.dailyLimit - bank.usedToday) {
                return message.reply(`❌ Daily limit exceeded. Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`);
            }

            let targetUser = null;
            let targetUserId = null;
            const users = normalizeUsersList(await usersData.getAll());
            for (const { userId, userData } of users) {
                if (cleanCardText(userData?.data?.bank?.accountNumber).toUpperCase() === targetAccount) {
                    targetUser = userData;
                    targetUserId = userId;
                    break;
                }
            }

            if (!targetUser) return message.reply("❌ Account number not found.");
            if (targetUserId === String(uid)) return message.reply("❌ Cannot transfer to your own account.");

            bank.balance -= amount;
            bank.usedToday += amount;
            targetUser.data.bank.balance += amount;

            bank.transactions.push({
                type: "sent",
                amount,
                to: targetUser.name || "User",
                time: Date.now(),
                method: "Account Transfer",
                account: targetAccount,
                balance: bank.balance
            });

            if (!Array.isArray(targetUser.data.bank.transactions)) targetUser.data.bank.transactions = [];
            targetUser.data.bank.transactions.push({
                type: "received",
                amount,
                from: data.name || "User",
                time: Date.now(),
                method: "Account Transfer",
                account: bank.accountNumber,
                balance: targetUser.data.bank.balance
            });

            await usersData.set(uid, { data: data.data });
            await usersData.set(targetUserId, { data: targetUser.data });

            return message.reply(
`✅ TRANSFER SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 Amount: ${this.formatMoney(amount)} BDT
📋 To: ${targetUser.name || "User"}
📈 Account: ${targetAccount}
💳 Your Bal: ${this.formatMoney(bank.balance)} BDT
📊 Daily Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`
            );
        }

        if (action === "deposit") {
            const amount = parseFloat(args[1]);
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Enter a valid amount.");

            bank.balance += amount;
            bank.transactions.push({
                type: "received",
                amount,
                from: "Deposit",
                time: Date.now(),
                balance: bank.balance
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ DEPOSIT SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 +${this.formatMoney(amount)} BDT
💳 New Balance: ${this.formatMoney(bank.balance)} BDT`
            );
        }

        if (action === "withdraw") {
            const amount = parseFloat(args[1]);
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Enter a valid amount.");
            if (amount > bank.balance) return message.reply("❌ Insufficient balance.");
            if (amount > bank.dailyLimit - bank.usedToday) {
                return message.reply(`❌ Daily limit exceeded. Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`);
            }

            bank.balance -= amount;
            bank.usedToday += amount;

            bank.transactions.push({
                type: "sent",
                amount,
                to: "Withdrawal",
                time: Date.now(),
                balance: bank.balance
            });

            await usersData.set(uid, { data: data.data });

            return message.reply(
`✅ WITHDRAWAL SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 -${this.formatMoney(amount)} BDT
💳 New Balance: ${this.formatMoney(bank.balance)} BDT
📊 Daily Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`
            );
        }

        if (action === "send") {
            if (!args[1] || !args[2]) return message.reply("❌ Usage: bank send <@user> <amount>");

            let targetId;
            if (args[1].startsWith("@")) {
                const mentions = Object.keys(event.mentions || {});
                if (mentions.length === 0) return message.reply("❌ Please mention a user.");
                targetId = mentions[0];
            } else {
                targetId = args[1];
            }

            const amount = parseFloat(args[2]);
            if (isNaN(amount) || amount <= 0) return message.reply("❌ Valid amount required.");
            if (amount > bank.balance) return message.reply("❌ Insufficient balance.");
            if (amount > bank.dailyLimit - bank.usedToday) {
                return message.reply(`❌ Daily limit exceeded. Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`);
            }

            const targetData = await usersData.get(targetId);
            if (!targetData.data) targetData.data = {};
            if (!targetData.data.bank) {
                targetData.data.bank = {
                    balance: 0,
                    registered: false,
                    card: null,
                    transactions: [],
                    accountNumber: this.generateAccountNumber(),
                    atmCodes: []
                };
            }

            if (!targetData.data.bank.registered) {
                return message.reply("❌ Recipient does not have a bank account.");
            }

            bank.balance -= amount;
            bank.usedToday += amount;
            targetData.data.bank.balance += amount;

            bank.transactions.push({
                type: "sent",
                amount,
                to: targetData.name || "User",
                time: Date.now(),
                method: "Direct Send",
                balance: bank.balance
            });

            if (!Array.isArray(targetData.data.bank.transactions)) targetData.data.bank.transactions = [];
            targetData.data.bank.transactions.push({
                type: "received",
                amount,
                from: data.name || "User",
                time: Date.now(),
                method: "Direct Send",
                balance: targetData.data.bank.balance
            });

            await usersData.set(uid, { data: data.data });
            await usersData.set(targetId, { data: targetData.data });

            return message.reply(
`✅ TRANSFER SUCCESS!
━━━━━━━━━━━━━━━━━━━
💰 Amount: ${this.formatMoney(amount)} BDT
👤 To: ${targetData.name || "User"}
💳 Your Bal: ${this.formatMoney(bank.balance)} BDT
📊 Daily Left: ${this.formatMoney(bank.dailyLimit - bank.usedToday)} BDT`
            );
        }

        if (action === "ministatement") {
            let statementText = "📋 MINI STATEMENT\n━━━━━━━━━━━━━━━━━━━\n";
            if (!bank.transactions.length) {
                statementText += "No transactions yet.\n";
            } else {
                bank.transactions.slice(-5).reverse().forEach((tx) => {
                    const symbol = tx.type === "received" ? "📥" : "📤";
                    statementText += `${symbol} ${this.formatMoney(tx.amount)} BDT\n`;
                    statementText += `   ${tx.type === "received" ? "From" : "To"}: ${cleanCardText(tx.from || tx.to, "Unknown")}\n`;
                    statementText += `   ${new Date(tx.time).toLocaleString()}\n\n`;
                });
            }
            statementText += `💳 Balance: ${this.formatMoney(bank.balance)} BDT`;
            return message.reply(statementText);
        }

        if (action === "history") {
            let historyText = "📝 TRANSACTION HISTORY\n━━━━━━━━━━━━━━━━━━━\n";
            if (!bank.transactions.length) {
                historyText += "No transactions yet.\n";
            } else {
                bank.transactions.slice(-15).reverse().forEach((tx, i) => {
                    const date = tx.time ? new Date(tx.time).toLocaleString() : "Invalid Date";
                    const method = tx.method ? ` [${cleanCardText(tx.method)}]` : "";
                    if (tx.type === "received") {
                        historyText += `${i + 1}. 📥 RECEIVED${method}\n`;
                        historyText += `   +${this.formatMoney(tx.amount)} BDT\n`;
                        historyText += `   From: ${cleanCardText(tx.from, "Unknown")}\n`;
                        historyText += `   📅 ${date}\n\n`;
                    } else {
                        historyText += `${i + 1}. 📤 SENT${method}\n`;
                        historyText += `   -${this.formatMoney(tx.amount)} BDT\n`;
                        historyText += `   To: ${cleanCardText(tx.to, "Unknown")}\n`;
                        historyText += `   📅 ${date}\n\n`;
                    }
                });
            }
            return message.reply(historyText);
        }

        if (action === "leaderboard") {
            const users = normalizeUsersList(await usersData.getAll());
            const richList = [];
            for (const { userId, userData } of users) {
                if (userData?.data?.bank?.registered && userData.data.bank.balance > 0) {
                    richList.push({
                        name: userData.name || "User",
                        balance: userData.data.bank.balance,
                        type: cleanCardText(userData.data.bank.accountType, "Standard"),
                        id: userId
                    });
                }
            }
            richList.sort((a, b) => b.balance - a.balance);

            let lbText = "👑 WEALTH LEADERBOARD\n━━━━━━━━━━━━━━━━━━━\n";
            if (richList.length === 0) {
                lbText += "No registered users yet.\n";
            } else {
                richList.slice(0, 10).forEach((user, index) => {
                    const medal = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `${index + 1}.`;
                    lbText += `${medal} ${user.name}\n`;
                    lbText += `   💰 ${this.formatMoney(user.balance)} BDT\n`;
                    lbText += `   🏦 ${user.type}\n\n`;
                });
            }
            return message.reply(lbText);
        }

        if (action === "account") {
            const activeCodes = bank.atmCodes?.filter((c) => !c.used && c.expiresAt > Date.now()).length || 0;
            const activeFD = bank.fixedDeposits?.filter((fd) => !fd.withdrawn).length || 0;
            const loanInfo = bank.loan && bank.loan.amount > 0
                ? `${this.formatMoney(bank.loan.amount)} BDT (Due: ${new Date(bank.loan.dueDate).toLocaleDateString()})`
                : "No active loan";

            return message.reply(
`💳 ACCOUNT DETAILS
━━━━━━━━━━━━━━━━━━━
🏦 Bank: Ultimate Bank
👤 Holder: ${data.name || "User"}
📈 Account: ${bank.accountNumber}
🏷️ Type: ${bank.accountType}
💴 Balance: ${this.formatMoney(bank.balance)} BDT
💎 Savings: ${this.formatMoney(bank.savings || 0)} BDT
📊 Credit Score: ${bank.creditScore}
🏧 ATM Codes: ${activeCodes} active
🏦 FD Count: ${activeFD}
💰 Loan: ${loanInfo}
📅 Joined: ${bank.createdAt ? new Date(bank.createdAt).toLocaleDateString() : "N/A"}
━━━━━━━━━━━━━━━━━━━`
            );
        }

        return message.reply(
`🏦 ULTIMATE BANK MENU
━━━━━━━━━━━━━━━━━━━
💳 ACCOUNT:
• register - Open account
• balance - Check balance
• account - Account details

💳 ATM CARD:
• card - View ATM card
• card back - View card back
• card designs - All designs
• atmcode - Generate ATM code
• atmwithdraw - Use ATM code

💸 TRANSACTIONS:
• deposit <amount> - Add money
• withdraw <amount> - Take money
• send <@user> <amount> - Send money
• transfer <acc#> <amount> - By account

💰 INVESTMENTS:
• fd - Fixed Deposit
• interest - Collect interest

🏦 LOANS:
• loan <amount> - Apply loan
• repay <amount> - Repay loan

📊 OTHERS:
• history - Full history
• ministatement - Last 5
• leaderboard - Top 10 rich

━━━━━━━━━━━━━━━━━━━
💡 Example:
bank card visa_platinum
bank card back
bank atmcode`
        );
    }
};
