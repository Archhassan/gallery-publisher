// Shrinks big videos with ffmpeg before they are uploaded. The original file is never changed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const FFMPEG_URL = 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64';
const FFMPEG_SHA256 = '04e1307997530f9cf2fe35cba2ca7e8875ca91da02f89d6c7243df819c94ad00';
const TARGET_MB = 24;

module.exports = function createVideo({ fetch, toolPath }) {
  async function ensureTool(onProgress) {
    if (fs.existsSync(toolPath)) return;
    let res;
    try { res = await fetch(FFMPEG_URL); } catch (e) { throw new Error('تعذّر تنزيل أداة تصغير الفيديو. تأكد من الإنترنت.'); }
    if (!res.ok) throw new Error('تعذّر تنزيل أداة تصغير الفيديو (' + res.status + ').');
    const total = Number(res.headers.get('content-length')) || 0;
    const chunks = [];
    let got = 0;
    for await (const c of res.body) {
      chunks.push(Buffer.from(c));
      got += c.length;
      if (total) onProgress({ stage: 'download', percent: Math.round(got / total * 100) });
    }
    const data = Buffer.concat(chunks);
    if (crypto.createHash('sha256').update(data).digest('hex') !== FFMPEG_SHA256) {
      throw new Error('ملف أداة التصغير وصل ناقصًا. أعد المحاولة.');
    }
    fs.writeFileSync(toolPath + '.part', data, { mode: 0o755 });
    fs.renameSync(toolPath + '.part', toolPath);
  }

  function run(args, onLine) {
    return new Promise((resolve, reject) => {
      const p = spawn(toolPath, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
      let log = '';
      p.stderr.on('data', d => { const t = d.toString(); log = (log + t).slice(-20000); if (onLine) onLine(t); });
      p.on('error', () => reject(new Error('تعذّر تشغيل أداة تصغير الفيديو.')));
      p.on('close', code => resolve({ code, log }));
    });
  }
  const seconds = m => Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);

  return {
    async compress(file, onProgress) {
      if (!file) throw new Error('تعذّر الوصول إلى ملف الفيديو. أضفه من جديد.');
      await ensureTool(onProgress);
      const info = await run(['-hide_banner', '-i', file]);
      const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(info.log);
      if (!d) throw new Error('تعذّرت قراءة الفيديو.');
      const duration = seconds(d);
      const videoKbps = Math.min(6000, Math.floor(TARGET_MB * 8192 * 0.94 / duration) - 96);
      if (videoKbps < 350) throw new Error('الفيديو طويل (' + Math.round(duration / 60) + ' دقيقة)، وتصغيره يفسد جودته. ارفعه على يوتيوب والصق رابطه.');
      const side = videoKbps >= 2200 ? 1080 : (videoKbps >= 900 ? 720 : 480);
      const fit = v => 'trunc(min(' + side + '\\,' + v + ')/2)*2';
      const scale = "scale=w='if(gt(iw\\,ih)\\,-2\\," + fit('iw') + ")':h='if(gt(iw\\,ih)\\," + fit('ih') + "\\,-2)'";
      const out = path.join(os.tmpdir(), 'gallery-video-' + Date.now() + '.mp4');
      try {
        const r = await run(['-hide_banner', '-y', '-i', file, '-map', '0:v:0', '-map', '0:a:0?', '-vf', scale,
          '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-maxrate', videoKbps + 'k', '-bufsize', videoKbps * 2 + 'k',
          '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-movflags', '+faststart', out], t => {
          const m = /time=(\d+):(\d+):([\d.]+)/.exec(t);
          if (m) onProgress({ stage: 'compress', percent: Math.min(99, Math.round(seconds(m) / duration * 100)) });
        });
        if (r.code !== 0) throw new Error('فشل تصغير الفيديو.');
        return fs.readFileSync(out);
      } finally { fs.rmSync(out, { force: true }); }
    }
  };
};
