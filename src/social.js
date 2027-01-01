// Facebook Page + Instagram publishing through the official Graph API.
// Runs in the main process: the page never sees the access tokens.
const GRAPH = 'https://graph.facebook.com/v25.0';
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = function createSocial({ fetch, load, save, wait = sleep }) {
  let state = null; // { pageId, pages: [{id, name, token, igId, igName}] }
  const get = () => (state = state || load() || { pageId: null, pages: [] });

  function view() {
    const s = get();
    return {
      connected: s.pages.length > 0, pageId: s.pageId,
      pages: s.pages.map(p => ({ id: p.id, name: p.name, instagram: p.igName || null }))
    };
  }

  async function graph(method, path, params) {
    const body = new URLSearchParams(params);
    const url = GRAPH + path + (method === 'GET' ? '?' + body : '');
    let res;
    try {
      res = await fetch(url, method === 'GET' ? {} : {
        method, body: body.toString(), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      });
    } catch (e) { throw new Error('تعذّر الاتصال بفيسبوك. تأكد من الإنترنت.'); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const err = data.error || {};
      if (err.code === 190) throw new Error('انتهى الربط أو المفتاح غير صحيح. ألغِ الربط واربط من جديد. (' + err.message + ')');
      if (err.code === 10 || err.code === 200) throw new Error('صلاحية ناقصة. (' + err.message + ')');
      throw new Error(err.message || 'خطأ من فيسبوك ' + res.status);
    }
    return data;
  }

  function page() {
    const s = get();
    const p = s.pages.find(x => x.id === s.pageId);
    if (!p) throw new Error('اربط صفحة فيسبوك أولاً.');
    return p;
  }

  return {
    status: async () => view(),

    async connect({ appId, appSecret, userToken }) {
      if (!appId || !appSecret || !userToken) throw new Error('املأ الخانات الثلاث أولاً.');
      const long = await graph('GET', '/oauth/access_token', {
        grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: userToken
      });
      const ask = fields => graph('GET', '/me/accounts', { fields, limit: '100', access_token: long.access_token });
      let accounts;
      try { accounts = await ask('id,name,access_token,instagram_business_account{id,username}'); }
      catch (e) { accounts = await ask('id,name,access_token'); } // Instagram permission not granted
      const pages = (accounts.data || []).filter(p => p.access_token).map(p => ({
        id: p.id, name: p.name, token: p.access_token,
        igId: p.instagram_business_account ? p.instagram_business_account.id : null,
        igName: p.instagram_business_account ? (p.instagram_business_account.username || 'instagram') : null
      }));
      if (!pages.length) throw new Error('لم تظهر أي صفحة. عند إنشاء Access Token اختر صفحتك وفعّل الصلاحيات المطلوبة.');
      const next = { pageId: pages[0].id, pages };
      save(next);
      state = next;
      return view();
    },

    async selectPage(id) {
      const s = get();
      if (!s.pages.some(p => p.id === id)) throw new Error('الصفحة غير موجودة.');
      const next = { ...s, pageId: id };
      save(next);
      state = next;
      return view();
    },

    async disconnect() { save(null); state = { pageId: null, pages: [] }; return view(); },

    async publishFacebook({ link, message }) {
      const p = page();
      // Make Facebook re-read the page first, and do not post a card without its image
      let card = null;
      for (let i = 0; i < 5; i++) {
        card = await graph('POST', '/', { id: link, scrape: 'true', access_token: p.token });
        if (card.image && card.image.length) break;
        card = null;
        await wait(6000);
      }
      if (!card) throw new Error('فيسبوك لم يقرأ صورة العمل بعد، فلم أنشر. انتظر دقيقة وأعد المحاولة.');
      const params = { link, access_token: p.token };
      if (message) params.message = message;
      const r = await graph('POST', '/' + p.id + '/feed', params);
      return { id: r.id };
    },

    async publishInstagram({ imageUrl, caption }) {
      const p = page();
      if (!p.igId) throw new Error('لا يوجد حساب إنستغرام احترافي مربوط بهذه الصفحة.');
      const box = await graph('POST', '/' + p.igId + '/media', { image_url: imageUrl, caption: caption || '', access_token: p.token });
      let ready = false;
      for (let i = 0; i < 20 && !ready; i++) {
        const st = await graph('GET', '/' + box.id, { fields: 'status_code', access_token: p.token });
        if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error('إنستغرام رفض الصورة.');
        ready = st.status_code === 'FINISHED';
        if (!ready) await wait(3000);
      }
      if (!ready) throw new Error('إنستغرام لم يجهّز الصورة بعد. أعد المحاولة.');
      const r = await graph('POST', '/' + p.igId + '/media_publish', { creation_id: box.id, access_token: p.token });
      return { id: r.id };
    }
  };
};
