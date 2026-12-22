const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ensureYtdl, YTDL_PATH } = require('./يوت');

const MAX_MB = 25;
const ALLOWED_HOSTS = ['instagram.com', 'tiktok.com'];

// يستخرج أول رابط انستا أو تيك توك من الرسالة
function findLink(text) {
  for (const raw of text.match(/https?:\/\/\S+/g) || []) {
    try {
      const { hostname } = new URL(raw);
      if (ALLOWED_HOSTS.some(h => hostname === h || hostname.endsWith('.' + h))) return raw;
    } catch (e) {}
  }
  return null;
}

function downloadVideo(url, dir) {
  return new Promise((resolve, reject) => {
    const args = [
      '-f', 'b[ext=mp4]/b',           // ملف واحد فيه صوت وصورة (بدون ffmpeg)
      '-S', 'vcodec:h264',            // صيغة يشغلها ماسنجر
      '--no-playlist',
      '--playlist-items', '1',
      '--max-filesize', `${MAX_MB}M`,
      '-o', path.join(dir, 'video.%(ext)s'),
      '--', url,
    ];
    execFile(YTDL_PATH, args, { timeout: 150000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      const found = fs.readdirSync(dir).find(f => !f.endsWith('.part'));
      if (!err && found) return resolve(path.join(dir, found));
      if (/larger than max-filesize/.test(stdout)) return reject(new Error('TOO_BIG'));
      reject(new Error((stderr || (err && err.message) || 'لا ملف').toString().slice(-300)));
    });
  });
}

module.exports = {
  name: 'تنزيل',

  async execute(api, event) {
    const threadID = String(event.threadID);
    const send = async (msg) => {
      try { await api.sendMessage(msg, threadID); } catch (e) {
        console.error('[تنزيل] فشل الإرسال:', e.message || e);
      }
    };

    const url = findLink(event.body || '');
    if (!url) return send('⚠️ مثال: تنزيل https://www.tiktok.com/@user/video/123');

    await send('⏳ جاري تنزيل الفيديو...');

    let dir = null;
    try {
      await ensureYtdl();
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanzil-'));
      const file = await downloadVideo(url, dir);
      await api.sendMessage({ attachment: fs.createReadStream(file) }, threadID);
    } catch (err) {
      console.error('[تنزيل] فشل:', err.message || err);
      await send(err.message === 'TOO_BIG'
        ? `❌ الفيديو أكبر من ${MAX_MB} ميغا.`
        : '❌ فشل التنزيل، تأكد أن الرابط صحيح والحساب عام.');
    } finally {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  }
};
