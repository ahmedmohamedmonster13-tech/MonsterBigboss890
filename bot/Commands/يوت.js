const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

// مسار yt-dlp: يُحمَّل تلقائياً أول مرة (نسخة مستقلة لا تحتاج Python)
const YTDL_PATH = process.env.YTDL_PATH || path.join(os.tmpdir(), 'yt-dlp');
const YTDL_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';

function download(url, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'User-Agent': 'mister-bot' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(download(res.headers.location, dest, redirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error('HTTP ' + res.statusCode));
      }
      const tmp = dest + '.part';
      const file = fs.createWriteStream(tmp);
      res.pipe(file);
      file.on('finish', () => file.close(() => {
        fs.renameSync(tmp, dest);
        fs.chmodSync(dest, 0o755);
        resolve();
      }));
      file.on('error', reject);
    }).on('error', reject);
  });
}

let ensuring = null;
async function ensureYtdl() {
  if (fs.existsSync(YTDL_PATH)) return;
  if (!ensuring) {
    console.log('[يوت] تحميل yt-dlp ...');
    ensuring = download(YTDL_URL, YTDL_PATH).finally(() => { ensuring = null; });
  }
  await ensuring;
}

function runYtdl(searchArg, extraArgs, outBase) {
  return new Promise((resolve, reject) => {
    const args = [
      searchArg,
      '-f', 'bestaudio[ext=m4a]/bestaudio',
      '--no-playlist',
      '--max-filesize', '25M',
      '-o', `${outBase}.%(ext)s`,
      ...extraArgs,
    ];
    // كوكيز يوتيوب اختيارية (ملف Netscape) لتجاوز "confirm you're not a bot"
    if (process.env.YT_COOKIES_FILE && fs.existsSync(process.env.YT_COOKIES_FILE)) {
      args.push('--cookies', process.env.YT_COOKIES_FILE);
    }
    execFile(YTDL_PATH, args, { timeout: 150000, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      const dir = path.dirname(outBase);
      const prefix = path.basename(outBase) + '.';
      const found = fs.readdirSync(dir).find(f => f.startsWith(prefix) && !f.endsWith('.part'));
      if (found && fs.statSync(path.join(dir, found)).size > 0) {
        resolve(path.join(dir, found));
      } else {
        reject(new Error((stderr || (err && err.message) || 'لا ملف').toString().slice(-300)));
      }
    });
  });
}

// يجرب يوتيوب أولاً، ثم ساوندكلاود إذا حجب يوتيوب الطلب (شائع على السيرفرات)
async function downloadAudio(query, outBase) {
  try {
    return await runYtdl(`ytsearch1:${query}`, ['--match-filter', 'duration<=900'], outBase);
  } catch (e) {
    console.error('[يوت] يوتيوب فشل:', e.message.replace(/\s+/g, ' ').slice(0, 200));
  }
  return await runYtdl(`scsearch5:${query}`, ['-i', '--max-downloads', '1'], outBase);
}

function cleanup(filePath) {
  try { if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch (e) {}
}

module.exports = {
  name: 'يوت',
  ensureYtdl,
  YTDL_PATH,

  async execute(api, event) {
    const threadID = String(event.threadID);
    const body = (event.body || '').trim();

    if (!body.startsWith('يوت ')) return;
    const query = body.slice('يوت '.length).trim();
    if (!query) {
      try { await api.sendMessage('⚠️ مثال: يوت Imagine Dragons Believer', threadID); } catch (e) {}
      return;
    }

    try { await api.sendMessage(`🎵 جاري البحث عن: "${query}"...`, threadID); } catch (e) {}

    const tmpDir = path.join(os.tmpdir(), 'yot');
    try { fs.mkdirSync(tmpDir, { recursive: true }); } catch (e) {}
    const outBase = path.join(tmpDir, 'yot-' + Date.now());
    let outFile = null;

    try {
      await ensureYtdl();
      outFile = await downloadAudio(query, outBase);

      const sizeMB = (fs.statSync(outFile).size / (1024 * 1024)).toFixed(2);
      console.log(`[يوت] إرسال ملف (${sizeMB} MB) إلى ${threadID}`);

      await api.sendMessage({ attachment: fs.createReadStream(outFile) }, threadID);
    } catch (err) {
      console.error('[يوت] فشل:', err.message);
      try { await api.sendMessage('❌ لم يتم العثور على المقطع أو فشل التحميل، جرب اسماً آخر.', threadID); } catch (e) {}
    } finally {
      cleanup(outFile);
    }
  }
};
