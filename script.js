/* ===== StyleNear Marketplace Engine (Customer + Seller + Admin Sync) ===== */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
  const esc = (s = "") => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const escUrl = (u = "") => { const s = String(u || "").trim(); return /^https?:\/\/|^images\//i.test(s) ? esc(s) : "images/p1.jpg"; };

  const AREAS = {
    mgroad: { label: "MG Road, Mangaluru", lat: 12.8741, lng: 74.8428 },
    kankanady: { label: "Kankanady, Mangaluru", lat: 12.8669, lng: 74.8592 },
    hampankatta: { label: "Hampankatta, Mangaluru", lat: 12.8698, lng: 74.8431 },
    kadri: { label: "Kadri, Mangaluru", lat: 12.8886, lng: 74.8576 }
  };

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
  }

  function getUserLoc() {
    return load("sn_user_loc", { key: "mgroad", ...AREAS.mgroad });
  }

  function shopDistanceKm(shop) {
    if (shop.type !== "off") return 0;
    const u = getUserLoc();
    if (shop.lat && shop.lng) return haversineKm(u.lat, u.lng, shop.lat, shop.lng);
    return shop.dist || 1.2;
  }

  // ===== 1. EMPTY STORE (100% Admin & Firestore Controlled — Zero Hardcoded Items) =====
  const SEED = {
    categories: [],
    products: [],
    shops: [],
    shopRequests: [],
    orders: [],
    coupons: [],
    customers: [],
    tickets: [],
    commissionRate: 10
  };

  const DEFAULT_CART = [];
  const DEFAULT_ADDR = [];

  // ===== 2. STORAGE ENGINE =====
  const load = (k, d) => {
    try {
      const v = localStorage.getItem(k);
      // XSS defense: neutralize angle brackets/quotes inside stored strings
      return v ? JSON.parse(v, (_, x) => typeof x === "string" ? x.replace(/</g, "‹").replace(/>/g, "›") : x) : d;
    } catch { return d; }
  };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  function getStore() {
    const s = load("sn_marketplace_v1", null);
    if (s && s.products && s.shops && s.orders) return s;
    const fresh = JSON.parse(JSON.stringify(SEED));
    save("sn_marketplace_v1", fresh);
    return fresh;
  }
  function saveStore(s) { save("sn_marketplace_v1", s); }

  function currentUid() {
    return window.SN_FB?.currentUser?.uid || "guest";
  }
  function cartKey() { return "sn_cart_" + currentUid(); }
  function wishKey() { return "sn_wish_" + currentUid(); }

  function getCart() {
    const uid = currentUid();
    return load(cartKey(), uid === "guest" ? DEFAULT_CART : []);
  }
  function setCart(c) {
    save(cartKey(), c);
    const uid = currentUid();
    if (uid !== "guest" && window.SN_FB) window.SN_FB.saveUserCart(uid, c);
    syncBadges();
  }
  function getWish() {
    const uid = currentUid();
    return new Set(load(wishKey(), []).map(String));
  }
  function setWish(w) {
    const arr = [...w].map(String);
    save(wishKey(), arr);
    const uid = currentUid();
    if (uid !== "guest" && window.SN_FB) window.SN_FB.saveUserWishlist(uid, arr);
    syncBadges();
  }

  function addToCart(item) {
    const cart = getCart().map((x) => ({ ...x }));
    const sz = item.size || "M";
    const found = cart.find((x) => String(x.id) === String(item.id) && x.kind === (item.kind || "on") && (x.size || "M") === sz);
    if (found) found.q += 1;
    else cart.push({ checked: true, q: 1, kind: "on", size: sz, mrp: Math.round(item.p * 1.4), meta: `Size: ${sz} | Standard`, ...item });
    setCart(cart);
  }

  // Sync per-user Cart & Wishlist + Dynamic Header Auth UI on Firebase Auth login/logout
  function syncHeaderAuth(user, role) {
    const actions = $(".header .actions");
    if (!actions) return;
    const oldBtn = $(".login, .account-pill, .account-menu-wrap", actions);
    if (!oldBtn) return;

    if (user) {
      const firstName = esc((user.displayName || user.email || "Account").split(" ")[0]);
      const avatar = esc(user.photoURL || "images/pages/avatar.jpg");
      const wrap = document.createElement("div");
      wrap.className = "account-menu-wrap";
      wrap.innerHTML = `
        <button type="button" class="btn account-pill" id="headerAccBtn">
          <img class="nav-avatar" src="${avatar}" alt="">
          <span>${firstName}</span>
          <svg class="chev"><use href="#i-down"/></svg>
        </button>
        <div class="account-drop" id="headerAccDrop" hidden>
          <a href="account.html">👤 My Profile</a>
          <a href="track.html">📦 Track Order</a>
          ${role === "shop_owner" ? `<a href="shop-dashboard.html">🏬 Seller Dashboard</a>` : ""}
          ${role === "admin" ? `<a href="admin.html">⚙ Admin Center</a>` : ""}
          <button type="button" data-logout="1" style="color:var(--danger)">🚪 Logout</button>
        </div>`;
      oldBtn.replaceWith(wrap);
    } else {
      const cur = location.pathname.split("/").pop() || "index.html";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn login";
      btn.innerHTML = `<svg viewBox="0 0 24 24" style="width:1.2rem;height:1.2rem"><path d="M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9ZM4 21c0-4 3.5-6 8-6s8 2 8 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><span>Login</span><svg viewBox="0 0 24 24" class="chev" style="width:.7rem;height:.7rem"><path d="m5 9 7 7 7-7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
      btn.onclick = () => { location.href = `login.html?return=${encodeURIComponent(cur)}`; };
      oldBtn.replaceWith(btn);
    }
  }

  document.addEventListener("click", async (e) => {
    if (e.target.closest("#headerAccBtn")) {
      const d = $("#headerAccDrop");
      if (d) d.hidden = !d.hidden;
      return;
    }
    if (!e.target.closest(".account-menu-wrap")) {
      const d = $("#headerAccDrop");
      if (d) d.hidden = true;
    }
    const logoutBtn = e.target.closest('[data-logout], a[href="login.html"]');
    if (logoutBtn && (logoutBtn.dataset.logout || /logout/i.test(logoutBtn.textContent))) {
      e.preventDefault();
      localStorage.removeItem("sn_admin_odp_until");
      localStorage.removeItem("sn_admin_session");
      if (window.SN_FB) { try { await window.SN_FB.logout(); } catch {} }
      toast("Logged out successfully");
      setTimeout(() => { location.href = "login.html"; }, 350);
    }
  });

  document.addEventListener("sn:auth", async (e) => {
    const user = e.detail?.user;
    const role = e.detail?.role;
    syncHeaderAuth(user, role);
    if (user && window.SN_FB) {
      const [remoteCart, remoteWish] = await Promise.all([
        window.SN_FB.loadUserCart(user.uid),
        window.SN_FB.loadUserWishlist(user.uid)
      ]);
      if (Array.isArray(remoteCart)) save(cartKey(), remoteCart);
      if (Array.isArray(remoteWish)) save(wishKey(), remoteWish);
    }
    syncBadges();
    document.dispatchEvent(new Event("sn:cartsync"));
  });

  function syncBadges() {
    const totalQ = getCart().reduce((s, i) => s + (i.q || 1), 0);
    $$("#cartCount, #count").forEach((el) => { el.textContent = totalQ; });
    const wSize = getWish().size;
    $$("#wishCount").forEach((el) => { el.textContent = wSize; el.hidden = wSize === 0; });
  }

  function statusClass(st) {
    if (st === "Delivered" || st === "Approved") return "delivered";
    if (st === "Cancelled" || st === "Rejected") return "cancelled";
    if (st === "Shipped" || st === "In Transit") return "shipped";
    return "out";
  }

  // ===== 3. TOAST, MODAL & IMAGE FALLBACK =====
  let toastTimer;
  function toast(msg) {
    let t = $("#toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "toast";
      t.className = "toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2600);
  }

  document.addEventListener("error", (e) => {
    if (e.target.tagName === "IMG" && !e.target.dataset.fallback) {
      e.target.dataset.fallback = "1";
      e.target.src = "images/p1.jpg";
    }
  }, true);

  function openModal(html) {
    closeModal();
    const wrap = document.createElement("div");
    wrap.className = "modal-backdrop";
    wrap.id = "snModal";
    wrap.innerHTML = `<div class="modal-card"><button class="modal-close" aria-label="Close">✕</button>${html}</div>`;
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target.closest(".modal-close")) closeModal();
    });
    document.body.appendChild(wrap);
    return wrap;
  }
  function closeModal() { $("#snModal")?.remove(); }

  // ===== 4. SHARED HEADER MENU & SEARCH =====
  const menuBtn = $("#menuBtn");
  const nav = $("#nav");
  if (menuBtn && nav) {
    menuBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = nav.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", open);
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("#nav, #menuBtn")) {
        nav.classList.remove("open");
        menuBtn.setAttribute("aria-expanded", "false");
      }
    });
  }
  const headerSearch = $("#search");
  if (headerSearch) {
    const box = headerSearch.closest(".search");
    if (box) {
      const drop = document.createElement("div");
      drop.className = "search-drop";
      drop.hidden = true;
      box.appendChild(drop);

      headerSearch.addEventListener("input", () => {
        const q = headerSearch.value.trim().toLowerCase();
        if (q.length < 2) { drop.hidden = true; return; }
        const store = getStore();
        const prods = store.products.filter((p) => p.status === "approved" && p.name.toLowerCase().includes(q)).slice(0, 4);
        const shops = store.shops.filter((s) => s.active && s.name.toLowerCase().includes(q)).slice(0, 2);
        if (!prods.length && !shops.length) { drop.hidden = true; return; }
        drop.innerHTML =
          prods.map((p) => `<div class="search-item" data-go="product.html?id=${p.id}"><img src="${esc(p.img)}" alt=""><div><b>${esc(p.name)}</b><div class="muted">${money(p.price)} • ${esc(p.shop)}</div></div></div>`).join("") +
          shops.map((s) => `<div class="search-item" data-go="shops.html?q=${encodeURIComponent(s.name)}"><img src="${esc(s.img)}" alt=""><div><b>🏬 ${esc(s.name)}</b><div class="muted">${s.type === "off" ? shopDistanceKm(s) + " km away" : "Online Store"}</div></div></div>`).join("");
        drop.hidden = false;
      });
      drop.addEventListener("click", (e) => {
        const item = e.target.closest("[data-go]");
        if (item) location.href = item.dataset.go;
      });
      document.addEventListener("click", (e) => { if (!box.contains(e.target)) drop.hidden = true; });
    }
    if (!$("#products") && !$("#shopsGrid")) {
      headerSearch.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && headerSearch.value.trim()) {
          location.href = `shops.html?q=${encodeURIComponent(headerSearch.value.trim())}`;
        }
      });
    }
  }

  // ===== LOCATION / GPS SYNC =====
  const citySel = $("#citySelect");
  if (citySel) {
    const cur = getUserLoc();
    if (AREAS[cur.key]) citySel.value = cur.key;
    citySel.addEventListener("change", () => {
      const val = citySel.value;
      if (val === "gps") {
        if (!navigator.geolocation) { toast("GPS not supported on this browser"); return; }
        toast("Detecting your GPS location...");
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            save("sn_user_loc", { key: "gps", label: "Live GPS", lat: pos.coords.latitude, lng: pos.coords.longitude });
            toast("Location updated via GPS 📍");
            document.dispatchEvent(new Event("sn:locchange"));
          },
          () => {
            citySel.value = "mgroad";
            save("sn_user_loc", { key: "mgroad", ...AREAS.mgroad });
            toast("GPS denied — using MG Road, Mangaluru");
            document.dispatchEvent(new Event("sn:locchange"));
          }
        );
      } else if (AREAS[val]) {
        save("sn_user_loc", { key: val, ...AREAS[val] });
        toast(`Location set to ${AREAS[val].label} 📍`);
        document.dispatchEvent(new Event("sn:locchange"));
      }
    });
  }

  // ===== 5. HOME PAGE (index.html) =====
  if ($("#products")) {
    let mode = "online";
    const wish = getWish();

    function renderHomeCategories() {
      const box = $("#homeCats");
      if (!box) return;
      const cats = getStore().categories || [];
      if (!cats.length) {
        box.innerHTML = `<p class="muted" style="grid-column:1/-1;text-align:center;padding:1rem">Categories will appear here once Admin adds them.</p>`;
        return;
      }
      box.innerHTML = cats.map((c) => `
        <a href="shops.html?cat=${encodeURIComponent(c.name)}"><img src="${esc(c.img || "images/cat-men.jpg")}" alt="${esc(c.name)}">${esc(c.name)}</a>`).join("");
    }

    function renderHomeProducts() {
      renderHomeCategories();
      const store = getStore();
      const activeShops = store.shops.filter((s) => s.active);
      const activeShopIds = new Set(activeShops.map((s) => s.id));
      const shopMap = Object.fromEntries(activeShops.map((s) => [s.id, s]));
      const q = ($("#search")?.value || "").trim().toLowerCase();

      // Show nearby shops strip in Offline mode based on user's location
      const strip = $("#nearbyStrip");
      if (strip) {
        if (mode === "offline") {
          const nearby = activeShops
            .filter((s) => s.type === "off")
            .map((s) => ({ ...s, km: shopDistanceKm(s) }))
            .sort((a, b) => a.km - b.km);
          strip.hidden = false;
          strip.innerHTML = nearby.map((s) => `
            <div class="nearby-pill" onclick="location.href='shops.html?mode=off'">
              <img src="${escUrl(s.img)}" alt="${esc(s.name)}" loading="lazy">
              <div><b>${esc(s.name)}</b><span>📍 ${Number(s.km || 0)} km away • 30–90 min</span></div>
            </div>`).join("");
        } else {
          strip.hidden = true;
          strip.innerHTML = "";
        }
      }

      const list = store.products.filter((p) =>
        p.status === "approved" &&
        p.stock > 0 &&
        (!p.shopId || activeShopIds.has(p.shopId)) &&
        (p.modes || ["online"]).includes(mode) &&
        p.name.toLowerCase().includes(q)
      );

      $("#products").innerHTML = list.map((p) => {
        const pct = Math.round((1 - p.price / p.mrp) * 100);
        const sObj = shopMap[p.shopId];
        const locTag = mode === "offline" && sObj ? `📍 ${shopDistanceKm(sObj)} km` : `🚚 Online`;
        return `
        <article class="card" data-pid="${esc(p.id)}">
          <span class="badge-off">${pct}% OFF</span>
          <div class="photo"><img src="${escUrl(p.img)}" alt="${esc(p.name)}" loading="lazy"></div>
          <button class="wish" data-wid="${esc(p.id)}" aria-label="Wishlist" aria-pressed="${wish.has(String(p.id))}">
            <svg><use href="#i-heart"/></svg>
          </button>
          <div class="info">
            <div class="shop-meta"><span>${esc(p.shop)}</span><span>⭐ ${Number(p.rating || 4.5)}</span></div>
            <h4>${esc(p.name)}</h4>
            <div class="price-row"><strong>${money(p.price)}</strong><span class="mrp">${money(p.mrp)}</span></div>
            <div class="shop-meta" style="color:var(--purple)"><span>${locTag}</span></div>
            <button class="btn add" data-addid="${esc(p.id)}">Add to Cart</button>
          </div>
        </article>`;
      }).join("");
      $("#empty").hidden = list.length > 0;
      if (!list.length) {
        $("#empty").textContent = store.products.length ? "Koi product nahi mila." : "No products live yet — Admin can add products from Admin Control Center.";
      }
    }

    document.addEventListener("sn:locchange", renderHomeProducts);
    document.addEventListener("sn:catalog", renderHomeProducts);

    function setMode(m) {
      mode = m;
      $$(".toggle button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === m));
      $$(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
      renderHomeProducts();
    }

    document.addEventListener("click", (e) => {
      const modeBtn = e.target.closest(".toggle button, .tabs button");
      if (modeBtn) { setMode(modeBtn.dataset.mode); return; }
      const pick = e.target.closest("[data-pick]");
      if (pick) setMode(pick.dataset.pick);

      const wBtn = e.target.closest("[data-wid]");
      if (wBtn) {
        e.stopPropagation();
        const id = String(wBtn.dataset.wid);
        wish.has(id) ? wish.delete(id) : wish.add(id);
        setWish(wish);
        wBtn.setAttribute("aria-pressed", wish.has(id));
        toast(wish.has(id) ? "Added to Wishlist ♥" : "Removed from Wishlist");
        return;
      }

      const addBtn = e.target.closest("[data-addid]");
      if (addBtn) {
        e.stopPropagation();
        const p = getStore().products.find((x) => String(x.id) === String(addBtn.dataset.addid));
        if (!p) return;
        addToCart({ id: p.id, n: p.name, p: p.price, mrp: p.mrp, img: p.img, kind: mode === "offline" ? "off" : "on", meta: `Size: M | ${p.shop}` });
        toast(`${p.name} added to cart ✓`);
        return;
      }

      const card = e.target.closest(".card[data-pid]");
      if (card) {
        const p = getStore().products.find((x) => String(x.id) === String(card.dataset.pid));
        if (!p) return;
        const modal = openModal(`
          <div class="grid g2" style="align-items:center">
            <img src="${escUrl(p.img)}" alt="${esc(p.name)}" style="width:100%;height:19rem;object-fit:cover;border-radius:.9rem;background:#f4efff">
            <div>
              <span class="pill soft">${esc(p.cat)} • ⭐ ${Number(p.rating || 4.5)}</span>
              <h2 style="margin:.5rem 0 .25rem;font-size:1.45rem">${esc(p.name)}</h2>
              <p class="muted">Sold by <b>${esc(p.shop)}</b> • Stock: <b>${Number(p.stock || 0)} left</b></p>
              <div style="display:flex;align-items:baseline;gap:.6rem;margin:.85rem 0">
                <strong style="font-size:1.6rem;color:var(--purple)">${money(p.price)}</strong>
                <span class="muted" style="text-decoration:line-through">${money(p.mrp)}</span>
                <span class="pill green">${Math.round((1 - p.price / p.mrp) * 100)}% OFF</span>
              </div>
              <b style="font-size:.85rem">Select Size:</b>
              <div class="size-pills"><button>S</button><button class="on">M</button><button>L</button><button>XL</button></div>
              <div style="display:flex;gap:.6rem;margin-bottom:.6rem">
                <button class="btn wide" id="mAdd">Add to Cart</button>
                <button class="btn orange wide" id="mBuy">Buy Now →</button>
              </div>
              <a class="btn line sm wide" href="product.html?id=${encodeURIComponent(p.id)}">View Full Product &amp; Store Pickup →</a>
            </div>
          </div>`);
        modal.addEventListener("click", (ev) => {
          const sb = ev.target.closest(".size-pills button");
          if (sb) { $$(".size-pills button", modal).forEach((b) => b.classList.remove("on")); sb.classList.add("on"); }
          if (ev.target.id === "mAdd" || ev.target.id === "mBuy") {
            const sz = $(".size-pills button.on", modal)?.textContent || "M";
            addToCart({ id: p.id, n: p.name, p: p.price, mrp: p.mrp, img: p.img, size: sz, kind: mode === "offline" ? "off" : "on", meta: `Size: ${sz} | ${p.shop}` });
            closeModal();
            if (ev.target.id === "mBuy") location.href = "cart.html";
            else toast(`${p.name} (${sz}) added to cart ✓`);
          }
        });
      }
    });

    // Sync live catalog from Firestore if available
    if (window.SN_FB) {
      window.SN_FB.fetchPublicCatalog().then((res) => {
        if (res && (res.shops.length || res.products.length)) {
          const store = getStore();
          if (res.shops.length) store.shops = res.shops;
          if (res.products.length) store.products = res.products;
          saveStore(store);
          if ($("#products")) renderHomeProducts();
          if ($("#shopsGrid")) renderShops();
        }
      });
    }

    $("#search")?.addEventListener("input", renderHomeProducts);
    renderHomeProducts();
  }

  // ===== 5B. LIVE FIRESTORE CATALOG SYNC (ALL CUSTOMER PAGES) =====
  async function syncPublicCatalog() {
    if (!window.SN_FB) return;
    const res = await window.SN_FB.fetchPublicCatalog();
    if (!res) return;
    const store = getStore();
    store.categories = res.categories || [];
    store.shops = res.shops || [];
    store.products = res.products || [];
    store.coupons = res.coupons || [];
    saveStore(store);
    document.dispatchEvent(new Event("sn:catalog"));
  }
  if (window.SN_FB) syncPublicCatalog();
  else document.addEventListener("sn:fbready", syncPublicCatalog);

  // ===== 6. SHOPS PAGE (shops.html) =====
  if ($("#shopsGrid")) {
    let shopMode = "all";
    const params = new URLSearchParams(location.search);
    if (params.get("q") && $("#search")) $("#search").value = params.get("q");
    if (params.get("cat")) {
      const targetCat = params.get("cat");
      $$('input[name="scat"]').forEach((cb) => { if (cb.value === targetCat) cb.checked = true; });
    }
    if (params.get("mode") === "off") {
      shopMode = "off";
      $$(".hero-toggle button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.smode === "off"));
    }
    document.addEventListener("sn:catalog", () => { renderShops(); });

    function renderShops() {
      const store = getStore();
      const q = ($("#search")?.value || "").trim().toLowerCase();
      const types = $$('input[name="stype"]:checked').map((i) => i.value);
      const minRate = Number($('input[name="srate"]:checked')?.value || 0);
      const maxDist = Number($('input[name="sdist"]:checked')?.value || 99);
      const cats = $$('input[name="scat"]:checked').map((i) => i.value);
      const sort = $("#shopSort")?.value || "pop";

      const activeShops = store.shops.filter((s) => s.active).map((s) => {
        const km = shopDistanceKm(s);
        return { ...s, km, delivery: s.type === "off" ? `${km} km away • 30–90 min` : "Fast Delivery (2–5 days)" };
      });

      let list = activeShops.filter((s) => {
        if (shopMode !== "all" && s.type !== shopMode) return false;
        if (types.length && !types.includes("all") && !types.includes(s.type)) return false;
        if (s.rating < minRate) return false;
        if (maxDist < 99 && (s.type !== "off" || s.km > maxDist)) return false;
        if (cats.length && !cats.some((c) => (s.fullCats || []).includes(c))) return false;
        if (q && !s.name.toLowerCase().includes(q) && !(s.fullCats || []).join(" ").toLowerCase().includes(q)) return false;
        return true;
      });

      if (sort === "rate") list.sort((a, b) => b.rating - a.rating);
      if (sort === "dist" || shopMode === "off") list.sort((a, b) => (a.km || 99) - (b.km || 99));

      $("#shopsCount").textContent = `Showing 1–${list.length} of ${activeShops.length} Active Shops`;
      $("#shopsGrid").innerHTML = list.map((s) => `
        <article class="shop-card">
          <div class="shop-cover">
            <img src="${escUrl(s.img)}" alt="${esc(s.name)}" loading="lazy">
            <span class="shop-badge ${s.type === "off" ? "off" : ""}">${s.type === "off" ? "🏬 Nearby Shop" : "🌐 Online Store"}</span>
            <button class="wish" data-shop-wish="${esc(s.id)}" aria-label="Save Shop"><svg><use href="#i-heart"/></svg></button>
          </div>
          <div class="shop-body">
            <div class="shop-top">
              <div class="shop-mono ${esc(s.color)}">${esc(s.mono)}</div>
              <div>
                <div class="shop-title">${esc(s.name)}</div>
                <div class="shop-rating">⭐ ${Number(s.rating || 4.5)} <span>(${esc(s.reviews)} reviews)</span></div>
              </div>
            </div>
            <div class="shop-tags">${(s.cats || []).map((c) => `<span>${esc(c)}</span>`).join("")}</div>
            <div class="shop-foot">
              <span>${s.type === "off" ? "📍 " : "🚚 "}${esc(s.delivery)}</span>
              <button class="btn sm ${s.type === "off" ? "orange" : ""}" data-visit="${esc(s.id)}">Visit Shop →</button>
            </div>
          </div>
        </article>`).join("") || `<p class="muted" style="grid-column:1/-1;text-align:center;padding:2rem">No shops match your selected filters.</p>`;
    }

    document.addEventListener("click", (e) => {
      const mBtn = e.target.closest(".hero-toggle button");
      if (mBtn) {
        shopMode = mBtn.dataset.smode;
        $$(".hero-toggle button").forEach((b) => b.setAttribute("aria-pressed", b === mBtn));
        renderShops();
      }
      const vBtn = e.target.closest(".view-btns button");
      if (vBtn) {
        $$(".view-btns button").forEach((b) => b.classList.remove("on"));
        vBtn.classList.add("on");
        $("#shopsGrid").classList.toggle("list-view", vBtn.dataset.view === "list");
      }
      const sw = e.target.closest("[data-shop-wish]");
      if (sw) {
        const on = sw.getAttribute("aria-pressed") === "true";
        sw.setAttribute("aria-pressed", String(!on));
        toast(!on ? "Shop saved to favorites ♥" : "Removed from favorites");
      }
      const visit = e.target.closest("[data-visit]");
      if (visit) {
        const store = getStore();
        const s = store.shops.find((x) => x.id === visit.dataset.visit);
        const shopProds = store.products.filter((p) => p.status === "approved" && (p.shopId === s.id || p.shop === s.name));
        const items = shopProds.length ? shopProds : store.products.filter((p) => p.status === "approved").slice(0, 4);
        const modal = openModal(`
          <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1rem">
            <div class="shop-mono ${esc(s.color)}" style="width:3.2rem;height:3.2rem;font-size:1.1rem">${esc(s.mono)}</div>
            <div><h2>${esc(s.name)}</h2><p class="muted">⭐ ${Number(s.rating || 4.5)} (${esc(s.reviews)} reviews) • ${esc(s.delivery)}</p></div>
          </div>
          <div class="grid g2">
            ${items.map((p) => `
              <div class="box" style="padding:.75rem;display:flex;gap:.75rem;align-items:center">
                <img src="${escUrl(p.img)}" style="width:4.5rem;height:4.5rem;object-fit:cover;border-radius:.6rem">
                <div style="flex:1"><b style="font-size:.88rem">${esc(p.name)}</b><div style="color:var(--purple);font-weight:800">${money(p.price)}</div></div>
                <button class="btn sm" data-shop-add="${esc(p.id)}">Add</button>
              </div>`).join("")}
          </div>`);
        modal.addEventListener("click", (ev) => {
          const ab = ev.target.closest("[data-shop-add]");
          if (ab) {
            const p = getStore().products.find((x) => String(x.id) === String(ab.dataset.shopAdd));
            if (!p) return;
            addToCart({ id: p.id, n: p.name, p: p.price, mrp: p.mrp, img: p.img, kind: s.type, meta: `From: ${s.name}` });
            toast(`${p.name} added from ${s.name} ✓`);
          }
        });
      }
    });

    document.addEventListener("change", (e) => { if (e.target.closest(".filters-panel, #shopSort")) renderShops(); });
    document.addEventListener("sn:locchange", renderShops);
    $("#search")?.addEventListener("input", renderShops);
    renderShops();
  }

  // ===== 7. CART PAGE (cart.html) =====
  if ($("#cartOnlineList")) {
    let appliedCoupon = null;

    function renderCart() {
      const store = getStore();
      const cart = getCart();
      if (store.products?.length) {
        let changed = false;
        cart.forEach((c) => {
          const live = store.products.find((x) => String(x.id) === String(c.id));
          if (live && (c.p !== Number(live.price) || c.mrp !== Number(live.mrp))) {
            c.p = Number(live.price);
            c.mrp = Number(live.mrp);
            changed = true;
          }
        });
        if (changed) save(cartKey(), cart);
      }
      const onItems = cart.map((c, idx) => ({ ...c, idx })).filter((c) => c.kind === "on");
      const offItems = cart.map((c, idx) => ({ ...c, idx })).filter((c) => c.kind === "off");

      const rowHtml = (i) => {
        const pct = i.mrp ? Math.round((1 - i.p / i.mrp) * 100) : 35;
        return `
          <div class="cart-item" data-idx="${i.idx}">
            <input type="checkbox" ${i.checked !== false ? "checked" : ""} aria-label="Select item">
            <img src="${escUrl(i.img)}" alt="${esc(i.n)}">
            <div class="cart-item-info">
              <h4>${esc(i.n)}</h4>
              <div class="meta">${esc(i.meta || "Size: M")}</div>
              <span class="pill ${i.kind === "on" ? "green" : "warn"}" style="margin-top:.35rem">${i.kind === "on" ? "In Stock" : "Nearby Shop"}</span>
            </div>
            <div class="cart-price">
              <strong>${money(i.p)}</strong>
              ${i.mrp ? `<span class="mrp">${money(i.mrp)}</span>` : ""}
              <span class="pill red">${pct}% OFF</span>
            </div>
            <div class="qty-box"><button data-q="-1">−</button><em>${i.q}</em><button data-q="1">+</button></div>
            <button class="del-btn" data-del="1" aria-label="Remove">🗑</button>
          </div>`;
      };

      $("#cartOnlineList").innerHTML = onItems.length ? onItems.map(rowHtml).join("") : `<p class="muted">No online items in cart.</p>`;
      $("#cartOfflineList").innerHTML = offItems.length ? offItems.map(rowHtml).join("") : `<p class="muted">No nearby shop items in cart.</p>`;
      $("#onCountBadge").textContent = `${onItems.reduce((s, i) => s + i.q, 0)} Items`;
      $("#offCountBadge").textContent = `${offItems.reduce((s, i) => s + i.q, 0)} Item${offItems.length === 1 ? "" : "s"}`;

      let onSum = 0, offSum = 0, onQty = 0, offQty = 0;
      cart.forEach((i) => {
        if (i.checked === false) return;
        if (i.kind === "on") { onSum += i.p * i.q; onQty += i.q; }
        else { offSum += i.p * i.q; offQty += i.q; }
      });
      const sub = onSum + offSum;
      const fee = onQty + offQty > 0 ? 49 : 0;
      let disc = 0;
      if (appliedCoupon && sub >= appliedCoupon.minOrder) {
        disc = appliedCoupon.type === "pct" ? Math.round((sub * appliedCoupon.value) / 100) : appliedCoupon.value;
      }
      const total = Math.max(0, sub + fee - disc);
      $("#sumOnLabel").textContent = `Online Products (${onQty} items)`;
      $("#sumOffLabel").textContent = `Offline Products (${offQty} items)`;
      if ($("#sumSub")) $("#sumSub").textContent = money(sub);
      $("#sumOn").textContent = money(onSum);
      $("#sumOff").textContent = money(offSum);
      $("#sumFee").textContent = money(fee);
      $("#sumTotal").textContent = money(total);

      const likeBox = $("#cartLikeGrid");
      if (likeBox) {
        const picks = getStore().products.filter((p) => p.status === "approved").slice(0, 5);
        likeBox.innerHTML = picks.map((p) => `
          <div class="card">
            <div class="photo"><img src="${esc(p.img)}" alt="${esc(p.name)}"></div>
            <div class="info"><h4>${esc(p.name)}</h4><strong>${money(p.price)}</strong><button class="btn add" data-like-add="${esc(p.id)}|${esc(p.name)}|${p.price}|${esc(p.img)}">Add to Cart</button></div>
          </div>`).join("") || `<p class="muted" style="grid-column:1/-1">Add products from Admin to see recommendations.</p>`;
      }
    }

    document.addEventListener("click", (e) => {
      const row = e.target.closest(".cart-item");
      if (row) {
        const idx = Number(row.dataset.idx);
        const cart = getCart();
        if (e.target.closest("[data-q]")) {
          cart[idx].q = Math.max(1, cart[idx].q + Number(e.target.closest("[data-q]").dataset.q));
          setCart(cart);
          renderCart();
        } else if (e.target.closest("[data-del]")) {
          cart.splice(idx, 1);
          setCart(cart);
          renderCart();
          toast("Item removed from cart");
        }
      }

      const addLike = e.target.closest("[data-like-add]");
      if (addLike) {
        const parts = addLike.dataset.likeAdd.split("|");
        const [id, n, p, img] = parts.length === 4 ? parts : ["1", parts[0], parts[1], parts[2]];
        addToCart({ id, n, p: Number(p), img, size: "M", kind: "on", meta: "Size: M | Trending Pick" });
        renderCart();
        toast(`${n} added to cart ✓`);
      }

      if (e.target.id === "applyCouponBtn") {
        const code = ($("#couponInput")?.value || "").trim().toUpperCase();
        const found = getStore().coupons.find((c) => c.code === code && c.active);
        if (found) {
          appliedCoupon = found;
          toast(`Coupon ${found.code} applied ✓`);
        } else {
          appliedCoupon = null;
          toast("Invalid or inactive coupon");
        }
        renderCart();
      }

      if (e.target.id === "checkoutBtn") {
        const cart = getCart().filter((i) => i.checked !== false);
        if (!cart.length) { toast("Please select at least 1 item"); return; }
        const total = $("#sumTotal").textContent;
        const addrs = load("sn_addresses", DEFAULT_ADDR);
        const savedPhone = load("sn_user_phone", window.SN_FB?.currentUser?.phoneNumber || "");
        const addrFieldHtml = addrs.length
          ? `<label class="field">Delivery Address<select id="chkAddr">${addrs.map((a) => `<option>${esc(a.label)} — ${esc(a.line)}</option>`).join("")}<option value="__new__">+ Enter New Address</option></select></label>
             <label class="field" id="chkNewAddrWrap" hidden>New Delivery Address *<textarea id="chkNewAddr" rows="2" placeholder="House/Flat, Street, Area, City - Pincode"></textarea></label>`
          : `<label class="field" id="chkNewAddrWrap">Delivery Address *<textarea id="chkNewAddr" rows="2" required placeholder="House/Flat, Street, Area, City - Pincode"></textarea></label>`;
        const modal = openModal(`
          <h2>Cashfree Secure Checkout</h2>
          <p class="muted" style="margin-bottom:1rem">Payable Amount: <b style="color:var(--purple)">${total}</b></p>
          <form id="checkoutForm">
            <label class="field">Delivery / Pickup Option<select id="chkPickup"><option value="delivery">🚚 Express Delivery (₹49)</option><option value="pickup">🏬 Reserve &amp; Pick Up in 20 Min (₹0 Fee)</option></select></label>
            <label class="field">Mobile Number (10 digits) *<input id="chkPhone" type="tel" maxlength="13" required value="${esc(savedPhone)}" placeholder="9876543210"></label>
            ${addrFieldHtml}
            <label class="field">Payment Method<select id="chkPay"><option>Cashfree UPI (GPay / PhonePe / Paytm)</option><option>Cashfree Card / NetBanking</option><option>Cash on Delivery (COD)</option></select></label>
            <button class="btn wide" type="submit">🔒 Pay &amp; Place Order (${total}) →</button>
          </form>`);
        const fullTotal = Number(total.replace(/[^0-9.]/g, ""));
        $("#chkPickup", modal).addEventListener("change", (ev) => {
          const isPick = ev.target.value === "pickup";
          const t = money(isPick ? Math.max(1, fullTotal - 49) : fullTotal);
          $("button[type=submit]", modal).textContent = `🔒 Pay & Place Order (${t}) →`;
          $("p b", modal).textContent = t;
          const na = $("#chkNewAddr", modal);
          if (na && !addrs.length) na.required = !isPick;
        });
        $("#chkAddr", modal)?.addEventListener("change", (ev) => {
          const wrap = $("#chkNewAddrWrap", modal);
          if (wrap) wrap.hidden = ev.target.value !== "__new__";
        });
        $("#checkoutForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const btn = $("button[type=submit]", modal);

          const payVal = $("#chkPay", modal).value;
          const payMode = payVal.includes("COD") ? "COD" : "CASHFREE";
          const pickupMode = $("#chkPickup", modal).value;
          const phoneDigits = ($("#chkPhone", modal).value || "").replace(/\D/g, "").slice(-10);
          if (!/^[6-9]\d{9}$/.test(phoneDigits)) {
            toast("Please enter a valid 10-digit mobile number");
            return;
          }
          save("sn_user_phone", phoneDigits);

          let addr = $("#chkAddr", modal)?.value || "";
          if (!addrs.length || addr === "__new__") {
            const newLine = ($("#chkNewAddr", modal)?.value || "").trim();
            if (pickupMode !== "pickup" && newLine.length < 8) {
              toast("Please enter your full delivery address");
              return;
            }
            if (newLine.length >= 8) {
              addr = newLine;
              const updatedAddrs = load("sn_addresses", []);
              updatedAddrs.push({ label: updatedAddrs.length ? "Saved" : "Home", line: newLine, def: !updatedAddrs.length });
              save("sn_addresses", updatedAddrs);
            } else {
              addr = "Store Pickup (20 min)";
            }
          }

          btn.disabled = true;
          btn.textContent = "Processing...";

          const token = window.SN_FB ? await window.SN_FB.getIdToken() : null;
          if (!token) {
            closeModal();
            toast("Please sign in to place your order");
            setTimeout(() => { location.href = "login.html?return=cart.html"; }, 500);
            return;
          }

          try {
            const resp = await fetch("/api/create-order", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({
                items: cart.map((c) => ({ productId: c.id, qty: c.q, size: c.size || "M" })),
                couponCode: appliedCoupon?.code || "",
                address: addr,
                phone: phoneDigits,
                paymentMethod: payMode,
                pickupMode
              })
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || "Order could not be created");

            if (payMode === "COD") {
              setCart(getCart().filter((i) => i.checked === false));
              closeModal();
              toast(`COD Order ${data.orderId} confirmed! ✓`);
              setTimeout(() => { location.href = `track.html?order_id=${encodeURIComponent(data.orderId)}`; }, 700);
              return;
            }

            if (!data.paymentSessionId || !window.Cashfree) {
              throw new Error("Payment session could not be started");
            }
            localStorage.setItem("sn_pending_clear_cart", String(data.orderId));
            closeModal();
            const cf = window.Cashfree({ mode: data.cashfreeMode || "production" });
            cf.checkout({ paymentSessionId: data.paymentSessionId, redirectTarget: "_self" });
          } catch (err) {
            toast(err.message || "Payment failed — please try again");
            btn.disabled = false;
            btn.textContent = "Try Again →";
          }
        });
      }
    });

    document.addEventListener("change", (e) => {
      if (e.target.matches(".cart-item input[type=checkbox]")) {
        const idx = Number(e.target.closest(".cart-item").dataset.idx);
        const cart = getCart();
        cart[idx].checked = e.target.checked;
        setCart(cart);
        renderCart();
      }
    });
    document.addEventListener("sn:cartsync", renderCart);
    document.addEventListener("sn:catalog", renderCart);
    renderCart();
  }

  // ===== 7B. PRODUCT DETAIL PAGE (product.html) =====
  if ($("#productDetail")) {
    function renderProductDetail() {
      const store = getStore();
      const pid = new URLSearchParams(location.search).get("id") || "1";
      const p = store.products.find((x) => String(x.id) === String(pid)) || store.products[0];
      if (!p) {
        $("#productDetail").innerHTML = `<div class="box" style="text-align:center;padding:2rem"><h2>Product Loading...</h2><p class="muted">If no products appear, Admin can publish products from Admin Control Center.</p></div>`;
        return;
      }
      const shopObj = store.shops.find((s) => s.id === p.shopId);
    const dist = shopObj && shopObj.type === "off" ? shopDistanceKm(shopObj) : null;
    const pct = Math.round((1 - p.price / p.mrp) * 100);
    let selSize = "M";
    let selFulfill = dist ? "pickup" : "online";

    $("#productDetail").innerHTML = `
      <div class="grid g2 box" style="padding:1.5rem;align-items:start">
        <div style="background:#f6f0ff;border-radius:1rem;overflow:hidden">
          <img src="${esc(p.img)}" alt="${esc(p.name)}" style="width:100%;height:26rem;object-fit:cover">
        </div>
        <div>
          <div style="display:flex;gap:.5rem;flex-wrap:wrap;margin-bottom:.6rem">
            <span class="pill soft">${esc(p.cat)}</span>
            <span class="pill green">⭐ ${p.rating} Verified</span>
            <span class="pill orange">${pct}% OFF</span>
          </div>
          <h1 style="font-size:1.85rem;margin-bottom:.3rem">${esc(p.name)}</h1>
          <p class="muted">Sold by <b>${esc(p.shop)}</b> ${dist ? `• 📍 ${dist} km away` : "• 🚚 Warehouse Store"} • <b>${p.stock} in stock</b></p>
          <div style="display:flex;align-items:baseline;gap:.75rem;margin:1rem 0">
            <strong style="font-size:2rem;color:var(--purple)">${money(p.price)}</strong>
            <span class="muted" style="text-decoration:line-through;font-size:1.1rem">${money(p.mrp)}</span>
          </div>
          <b style="font-size:.86rem">Select Size:</b>
          <div class="size-pills" id="pdSizes"><button>S</button><button class="on">M</button><button>L</button><button>XL</button></div>
          <b style="font-size:.86rem">Fulfillment Option:</b>
          <div class="size-pills" id="pdFulfill">
            <button class="${selFulfill === "online" ? "on" : ""}" data-ff="online">🚚 Express Delivery (₹49)</button>
            <button class="${selFulfill === "pickup" ? "on" : ""}" data-ff="pickup">🏬 Reserve &amp; Pick Up in 20 Min (₹0)</button>
          </div>
          <div style="display:flex;gap:.75rem;margin-top:1.1rem">
            <button class="btn wide" id="pdAdd">🛒 Add to Cart</button>
            <button class="btn orange wide" id="pdBuy">⚡ Buy Now →</button>
          </div>
        </div>
      </div>`;

    $("#pdSizes")?.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$("#pdSizes button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      selSize = b.textContent;
    });
    $("#pdFulfill")?.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      $$("#pdFulfill button").forEach((x) => x.classList.remove("on"));
      b.classList.add("on");
      selFulfill = b.dataset.ff;
    });
    $("#pdAdd")?.addEventListener("click", () => {
      addToCart({ id: p.id, n: p.name, p: p.price, mrp: p.mrp, img: p.img, size: selSize, kind: selFulfill === "pickup" ? "off" : "on", meta: `Size: ${selSize} | ${selFulfill === "pickup" ? "20-Min Pickup" : p.shop}` });
      toast(`${p.name} (${selSize}) added to your cart ✓`);
    });
    $("#pdBuy")?.addEventListener("click", () => {
      addToCart({ id: p.id, n: p.name, p: p.price, mrp: p.mrp, img: p.img, size: selSize, kind: selFulfill === "pickup" ? "off" : "on", meta: `Size: ${selSize} | ${selFulfill === "pickup" ? "20-Min Pickup" : p.shop}` });
      location.href = "cart.html";
    });
    }
    document.addEventListener("sn:catalog", renderProductDetail);
    renderProductDetail();
  }

  // ===== 8. TRACK ORDER PAGE (track.html) =====
  if ($("#trackOrderId")) {
    const reqOrderId = new URLSearchParams(location.search).get("order_id");
    let currentTrackOrder = null;

    function renderTrackOrder(ord) {
      currentTrackOrder = ord || null;
      if (!ord) {
        $("#trackOrderId").textContent = "No Active Orders";
        $("#trackDate").textContent = "Place an order from your cart to track it live here.";
        $("#trackStatus").textContent = "—";
        return;
      }
      const pStat = String(ord.paymentStatus || "").toUpperCase();
      const isCancelled = ord.status === "Cancelled" || pStat === "PAID_NEEDS_REFUND" || pStat === "FAILED" || pStat === "CANCELLED";
      const isUnpaidPending = ord.paymentMethod !== "COD" && pStat === "PENDING";

      if (!isUnpaidPending && !isCancelled && localStorage.getItem("sn_pending_clear_cart") === String(ord.id)) {
        localStorage.removeItem("sn_pending_clear_cart");
        setCart(getCart().filter((i) => i.checked === false));
      }

      $("#trackOrderId").textContent = `Order ${ord.id}`;
      $("#trackDate").textContent = `Ordered on: ${ord.date || ord.createdAt?.slice(0, 10) || "Just Now"} • ${ord.payment || pStat || "Pending"}`;

      if (isCancelled) {
        $("#trackStatus").textContent = pStat === "PAID_NEEDS_REFUND" ? "● Refund Initiated" : "● Cancelled / Failed";
        $("#trackStatus").className = "pill red";
      } else if (isUnpaidPending) {
        $("#trackStatus").textContent = "● Payment Pending";
        $("#trackStatus").className = "pill warn";
      } else {
        $("#trackStatus").textContent = `● ${ord.status}`;
        $("#trackStatus").className = `pill ${statusClass(ord.status) === "delivered" ? "green" : "warn"}`;
      }

      const stepIdx = isCancelled || isUnpaidPending
        ? 0
        : ord.status === "Delivered" ? 4 : (ord.status === "Out for Delivery" || ord.status === "Shipped") ? 3 : ord.status === "Preparing" ? 2 : 1;
      const firstLabel = isCancelled
        ? ["Order Cancelled", pStat === "PAID_NEEDS_REFUND" ? "Out of stock — refund initiated" : "Payment not completed"]
        : isUnpaidPending
          ? ["Payment Pending", "Awaiting payment confirmation"]
          : ["Order Placed", "Order confirmed"];
      const labels = [
        firstLabel,
        ["Preparing", "Packed by shop"],
        ["Out for Delivery", ord.pickupMode === "pickup" ? "Ready for pickup" : "Rider on the way"],
        ["Delivered", "Order completed"]
      ];
      if ($("#trackSteps")) {
        $("#trackSteps").innerHTML = labels.map((l, i) => `<li class="${i < stepIdx ? "done" : ""}"><b>${l[0]}</b>${i < stepIdx ? "✓ Done" : l[1]}</li>`).join("");
      }
      if ($("#trackTimeline")) {
        $("#trackTimeline").innerHTML = labels.map((l, i) => `
          <li><span class="tl-dot ${i + 1 === stepIdx ? "active" : i < stepIdx ? "" : "pending"}">${i < stepIdx ? "✓" : i + 1 === stepIdx ? "🚚" : "•"}</span>
          <div><b>${l[0]}</b><div class="muted">${l[1]}</div></div></li>`).join("");
      }
      if ($("#trackRiderTop")) $("#trackRiderTop").textContent = `Rider: ${ord.rider || "Assigning..."}`;
      if ($("#trackRiderBot")) $("#trackRiderBot").textContent = `Rider: ${ord.rider || "Assigning..."}`;
      if ($("#trackItemsHead")) $("#trackItemsHead").textContent = `🛍 Order Items (${(ord.items || []).length})`;
      if ($("#trackItemsList")) {
        $("#trackItemsList").innerHTML = (ord.items || []).map((it) => `
          <div class="box" style="display:flex;gap:.85rem;align-items:center;padding:.8rem">
            <img src="${esc(it.img || "images/p1.jpg")}" alt="" style="width:4.5rem;height:4.5rem;object-fit:cover;border-radius:.6rem">
            <div><b>${esc(it.name)}</b><div class="muted">${esc(it.meta || "Size: M")} × ${it.qty || 1}</div><strong style="color:var(--purple)">${money(it.price)}</strong></div>
          </div>`).join("");
      }
    }

    async function loadTrack() {
      let ord = null;
      if (window.SN_FB?.currentUser) {
        const fbOrders = await window.SN_FB.fetchUserOrders(window.SN_FB.currentUser.uid);
        ord = reqOrderId ? fbOrders.find((o) => o.id === reqOrderId) : fbOrders[0];
      }
      if (!ord) {
        const localOrders = getStore().orders || [];
        ord = reqOrderId ? localOrders.find((o) => o.id === reqOrderId) : localOrders[0];
      }
      renderTrackOrder(ord);
    }

    document.addEventListener("sn:auth", loadTrack);
    loadTrack();
    let zoom = 1;
    document.addEventListener("click", (e) => {
      if (e.target.id === "zoomIn") { zoom = Math.min(1.4, zoom + 0.15); $("#trackMapImg").style.transform = `scale(${zoom})`; }
      if (e.target.id === "zoomOut") { zoom = Math.max(1, zoom - 0.15); $("#trackMapImg").style.transform = `scale(${zoom})`; }
      if (e.target.id === "largerMapBtn") {
        openModal(`<h3>Live Delivery Route — Mangaluru</h3><img src="images/pages/map.jpg" style="width:100%;border-radius:.8rem;margin-top:.8rem">`);
      }
      if (e.target.id === "reqReturnBtn") {
        if (!currentTrackOrder) { toast("No order selected for return"); return; }
        const modal = openModal(`
          <h3>Request Return / Exchange</h3>
          <p class="muted" style="margin:.35rem 0 .8rem">Order: <b>${esc(currentTrackOrder.id)}</b></p>
          <form id="retForm">
            <label class="field">Reason<select id="retReason"><option>Size / Fit Issue</option><option>Damaged / Defective Item</option><option>Wrong Item Delivered</option></select></label>
            <button class="btn wide" type="submit">Submit Return Request</button>
          </form>`);
        $("#retForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const reason = $("#retReason", modal).value;
          const u = window.SN_FB?.currentUser;
          try {
            if (window.SN_FB) {
              await window.SN_FB.submitContactTicket({
                type: "return",
                orderId: currentTrackOrder.id,
                uid: u?.uid || "guest",
                name: u?.displayName || currentTrackOrder.customer || "Customer",
                email: u?.email || currentTrackOrder.email || "",
                phone: currentTrackOrder.phone || "",
                message: `Return Request for ${currentTrackOrder.id}: ${reason}`
              });
            }
            closeModal();
            toast("Return request sent to Admin for approval ✓");
          } catch (err) {
            toast(err.message || "Could not submit return request");
          }
        });
      }
      if (e.target.dataset.toast) toast(e.target.dataset.toast);
    });
  }

  // ===== 9. ACCOUNT PAGE (account.html) =====
  if ($("#accSidebar")) {
    async function renderAccount() {
      const store = getStore();
      const addrs = load("sn_addresses", DEFAULT_ADDR);
      const wallet = load("sn_wallet", 250);
      let myOrders = store.orders || [];
      if (window.SN_FB?.currentUser) {
        const fbOrders = await window.SN_FB.fetchUserOrders(window.SN_FB.currentUser.uid);
        if (fbOrders.length) myOrders = fbOrders;
      }
      $("#accWalletVal").textContent = money(wallet);
      $("#accWalletBig").textContent = money(wallet);
      $("#accWishVal").textContent = getWish().size;
      $("#accOrdersVal").textContent = myOrders.length;

      $("#accOrdersList").innerHTML = myOrders.slice(0, 4).map((o) => `
        <div class="cart-item">
          <img src="${escUrl(o.items?.[0]?.img || "images/pages/dress.jpg")}" alt="" style="width:3.4rem;height:3.4rem">
          <div class="cart-item-info"><h4>${esc(o.id)}</h4><div class="meta">${esc(o.date || o.createdAt?.slice(0, 10) || "")}</div></div>
          <span class="st ${statusClass(o.status)}">${esc(o.status)}</span>
          <strong>${money(o.amount)}</strong>
          <a class="btn sm" href="track.html?order_id=${encodeURIComponent(o.id)}">Track Order</a>
        </div>`).join("") || `<p class="muted">No orders yet.</p>`;

      $("#accAddrList").innerHTML = addrs.map((a, idx) => `
        <div class="box" style="padding:.8rem;margin-bottom:.65rem;background:${a.def ? "#faf7ff" : "#fff"}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <b>${esc(a.label)}</b>
            ${a.def ? `<span class="pill purple">Default</span>` : `<button class="muted" data-del-addr="${idx}">🗑</button>`}
          </div>
          <p class="muted" style="margin-top:.25rem">${esc(a.line)}</p>
        </div>`).join("") || `<p class="muted">No saved addresses yet.</p>`;
    }

    document.addEventListener("click", (e) => {
      const tab = e.target.closest("#accSidebar [data-acc-tab]");
      if (tab) {
        $$("#accSidebar [data-acc-tab]").forEach((b) => b.classList.remove("on"));
        tab.classList.add("on");
        toast(`Viewing ${tab.textContent.trim()}`);
      }
      if (e.target.id === "addAddrBtn") {
        const modal = openModal(`
          <h3>Add New Address</h3>
          <form id="addrForm" style="margin-top:.8rem">
            <label class="field">Label (Home / Office)<input id="aLabel" required placeholder="Office"></label>
            <label class="field">Full Address<textarea id="aLine" rows="3" required placeholder="Street, Area, Mangaluru - 575001"></textarea></label>
            <button class="btn wide">Save Address</button>
          </form>`);
        $("#addrForm", modal).addEventListener("submit", (ev) => {
          ev.preventDefault();
          const addrs = load("sn_addresses", DEFAULT_ADDR);
          addrs.push({ label: $("#aLabel", modal).value, line: $("#aLine", modal).value, def: false });
          save("sn_addresses", addrs);
          closeModal();
          renderAccount();
          toast("New address saved ✓");
        });
      }
      if (e.target.id === "addMoneyBtn") {
        save("sn_wallet", load("sn_wallet", 250) + 500);
        renderAccount();
        toast("₹500 added to StyleNear Wallet ✓");
      }
      const delA = e.target.closest("[data-del-addr]");
      if (delA) {
        const addrs = load("sn_addresses", DEFAULT_ADDR);
        addrs.splice(Number(delA.dataset.delAddr), 1);
        save("sn_addresses", addrs);
        renderAccount();
        toast("Address removed");
      }
    });
    document.addEventListener("sn:auth", (e) => {
      const u = e.detail?.user;
      if (u) {
        if ($("#accUserName")) $("#accUserName").innerHTML = `${esc(u.displayName || "StyleNear User")} <span style="color:var(--purple);font-size:1.3rem">✔</span>`;
        if ($("#accUserMeta")) $("#accUserMeta").textContent = u.email || u.phoneNumber || "+91 98765 43210";
        if ($("#accUserAvatar") && u.photoURL) $("#accUserAvatar").src = u.photoURL;
      }
      renderAccount();
    });
    document.addEventListener("sn:cartsync", renderAccount);
    renderAccount();
  }

  // ===== 10. LOGIN + SIGNUP + GOOGLE + SELLER REGISTRATION (login.html) =====
  if ($("#loginForm")) {
    const retParam = new URLSearchParams(location.search).get("return");
    const safeReturn = retParam && /^[a-z0-9\-]+\.html$/i.test(retParam) && retParam !== "login.html" ? retParam : null;
    let targetPage = safeReturn || "account.html";
    let isSignup = false;
    let authInProgress = false;

    function setAuthMode(signup) {
      isSignup = signup;
      $("#tabSignIn")?.classList.toggle("on", !isSignup);
      $("#tabSignUp")?.classList.toggle("on", isSignup);
      $("#signupFields").hidden = !isSignup;
      $("#signupConfirmWrap").hidden = !isSignup;
      $("#pwdStrengthWrap").hidden = !isSignup;
      $("#loginExtras").style.display = isSignup ? "none" : "flex";
      $("#regName").required = isSignup;
      $("#regPhone").required = isSignup;
      $("#regPwd2").required = isSignup;
      $("#authTitle").textContent = isSignup ? "Create Your Account" : "Welcome to StyleNear";
      $("#authSub").textContent = isSignup ? "Join StyleNear for online & nearby shopping" : "Sign in or create an account in seconds";
      $("#authSubmitBtn").textContent = isSignup ? "✨ Create Account →" : "👤 Login →";
    }

    // Auto-redirect away from login.html once authenticated
    document.addEventListener("sn:auth", (e) => {
      const u = e.detail?.user;
      const role = e.detail?.role;
      if (u && !authInProgress) {
        const dest = safeReturn || (role === "admin" ? "admin.html" : role === "shop_owner" ? "shop-dashboard.html" : "account.html");
        $("#authTitle").textContent = `Welcome, ${(u.displayName || u.email || "User").split(" ")[0]}!`;
        $("#authSub").textContent = "Redirecting to your profile...";
        setTimeout(() => { location.href = dest; }, 350);
      }
    });

    $("#loginEmail")?.addEventListener("input", (e) => {
      const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.target.value.trim());
      if ($("#emailValidTick")) $("#emailValidTick").hidden = !ok;
    });

    $("#loginPwd")?.addEventListener("input", (e) => {
      if (!isSignup) return;
      const v = e.target.value;
      let score = 0;
      if (v.length >= 6) score++;
      if (/[A-Z]/.test(v) && /[0-9]/.test(v)) score++;
      if (v.length >= 10 || /[^A-Za-z0-9]/.test(v)) score++;
      const bar = $("#pwdMeterBar"), txt = $("#pwdMeterTxt");
      if (!bar || !txt) return;
      if (!v) { bar.style.width = "0"; txt.textContent = ""; return; }
      if (score <= 1) { bar.style.width = "33%"; bar.style.background = "#d6284d"; txt.textContent = "Weak password"; txt.style.color = "#d6284d"; }
      else if (score === 2) { bar.style.width = "66%"; bar.style.background = "#e85d0c"; txt.textContent = "Medium password"; txt.style.color = "#e85d0c"; }
      else { bar.style.width = "100%"; bar.style.background = "#0f9d63"; txt.textContent = "Strong password ✓"; txt.style.color = "#0f9d63"; }
    });

    document.addEventListener("click", async (e) => {
      const rBtn = e.target.closest(".role-tabs button");
      if (rBtn) {
        $$(".role-tabs button").forEach((b) => b.classList.remove("on"));
        rBtn.classList.add("on");
        targetPage = rBtn.dataset.target;
      }
      if (e.target.id === "tabSignIn") { setAuthMode(false); return; }
      if (e.target.id === "tabSignUp") { setAuthMode(true); return; }
      if (e.target.id === "togglePartnerRole" || e.target.closest("#togglePartnerRole")) {
        const pw = $("#partnerRoleWrap");
        if (pw) pw.hidden = !pw.hidden;
        return;
      }
      if (e.target.id === "togglePwd") {
        const inp = $("#loginPwd");
        inp.type = inp.type === "password" ? "text" : "password";
      }
      if (e.target.id === "forgotPwdBtn") {
        const email = $("#loginEmail")?.value.trim();
        if (!email || !email.includes("@")) { toast("Enter your email address first"); return; }
        if (!window.SN_FB) { toast("Firebase loading, try again in a second"); return; }
        try {
          await window.SN_FB.resetPassword(email);
          toast("Password reset link sent to your email ✓");
        } catch (err) {
          toast(err.message || "Could not send reset email");
        }
        return;
      }
      if (e.target.id === "googleLoginBtn" || e.target.closest("#googleLoginBtn")) {
        if (location.protocol === "file:") {
          toast("Google Sign-In requires http/https (open on Vercel or localhost)");
          return;
        }
        if (!window.SN_FB) {
          toast("Firebase is still loading, please click again");
          return;
        }
        const gBtn = $("#googleLoginBtn");
        gBtn.disabled = true;
        authInProgress = true;
        try {
          const u = await window.SN_FB.loginWithGoogle();
          if (u) {
            toast(`Welcome ${u.displayName || u.email} ✓`);
            setTimeout(() => { location.href = targetPage; }, 450);
          }
        } catch (err) {
          authInProgress = false;
          gBtn.disabled = false;
          if (err.code === "auth/unauthorized-domain") toast("Add this domain in Firebase Auth → Authorized Domains");
          else if (err.code === "auth/operation-not-allowed") toast("Enable Google Sign-In in Firebase Auth → Sign-in method");
          else toast(err.message || "Google Sign-In failed");
        }
        return;
      }
      if (e.target.id === "openSellerRegBtn") {
        const modal = openModal(`
          <h2>Apply as StyleNear Shop Owner</h2>
          <p class="muted" style="margin-bottom:1rem">Your shop request goes directly to Admin for KYC &amp; approval.</p>
          <form id="sellerRegForm">
            <div class="grid g2" style="gap:.7rem">
              <label class="field">Shop Name *<input id="srName" required placeholder="e.g. Coastal Wear"></label>
              <label class="field">Owner Name *<input id="srOwner" required placeholder="e.g. Rahul Shetty"></label>
              <label class="field">Mobile Number *<input id="srPhone" required placeholder="+91 98450 00000"></label>
              <label class="field">Email *<input id="srEmail" type="email" required placeholder="shop@domain.com"></label>
            </div>
            <div class="grid g2" style="gap:.7rem">
              <label class="field">Shop Type<select id="srType"><option value="off">Nearby Offline Shop</option><option value="on">Online Warehouse Store</option></select></label>
              <label class="field">Area / City<input id="srArea" required placeholder="MG Road, Mangaluru (1.1 km)"></label>
            </div>
            <label class="field">GSTIN / Shop License No.<input id="srGst" required placeholder="29ABCDE1234F1Z5"></label>
            <button class="btn wide" type="submit">Submit Shop Request to Admin →</button>
          </form>`);
        $("#sellerRegForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const reqObj = {
            id: "req" + Date.now(),
            shopName: $("#srName", modal).value.trim(),
            owner: $("#srOwner", modal).value.trim(),
            phone: $("#srPhone", modal).value.trim(),
            email: $("#srEmail", modal).value.trim(),
            type: $("#srType", modal).value,
            area: $("#srArea", modal).value.trim(),
            gst: $("#srGst", modal).value.trim(),
            cats: ["Men's Fashion", "Women's Fashion"],
            status: "pending",
            date: "Just Now"
          };
          if (!window.SN_FB?.currentUser) {
            toast("Please sign in first to submit a shop request");
            return;
          }
          try {
            const docRef = await window.SN_FB.submitShopRequest(reqObj);
            if (docRef?.id) reqObj.id = docRef.id;
            const store = getStore();
            store.shopRequests.unshift(reqObj);
            saveStore(store);
            closeModal();
            toast("Shop request submitted to Firestore & Admin ✓");
          } catch (err) {
            toast(err.message || "Could not submit shop request");
          }
        });
      }
      if (e.target.dataset.toast) toast(e.target.dataset.toast);
    });

    $("#loginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("#loginEmail")?.value.trim();
      const pwd = $("#loginPwd")?.value;
      const subBtn = $("#authSubmitBtn");

      if (isSignup) {
        const name = $("#regName")?.value.trim();
        const phone = $("#regPhone")?.value.trim();
        const pwd2 = $("#regPwd2")?.value;
        if (pwd !== pwd2) { toast("Passwords do not match"); return; }
        if (!window.SN_FB) { toast("Firebase is loading, try again"); return; }
        authInProgress = true;
        subBtn.disabled = true;
        subBtn.textContent = "Creating Account...";
        try {
          await window.SN_FB.registerWithEmail(email, pwd, name, phone);
          toast("Account created! Welcome to StyleNear ✓");
          setTimeout(() => { location.href = targetPage; }, 500);
        } catch (err) {
          authInProgress = false;
          subBtn.disabled = false;
          subBtn.textContent = "✨ Create Account →";
          if (err.code === "auth/email-already-in-use") toast("Email already registered — please Sign In");
          else if (err.code === "auth/operation-not-allowed") toast("Enable Email/Password in Firebase Auth Console");
          else toast(err.message || "Sign-up failed");
        }
        return;
      }

      if (window.SN_FB && email) {
        authInProgress = true;
        subBtn.disabled = true;
        subBtn.textContent = "Signing in...";
        try {
          await window.SN_FB.loginWithEmail(email, pwd);
          toast("Login successful! Redirecting...");
          setTimeout(() => { location.href = targetPage; }, 400);
          return;
        } catch (err) {
          authInProgress = false;
          subBtn.disabled = false;
          subBtn.textContent = "👤 Login →";
          if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" || err.code === "auth/user-not-found") {
            toast("Wrong email or password (or click Create Account)");
            return;
          }
          toast(err.message || "Login failed");
          return;
        }
      }
      toast("Login successful! Redirecting...");
      setTimeout(() => { location.href = targetPage; }, 450);
    });
  }

  // ===== 11. CONTACT PAGE (contact.html) =====
  if ($("#contactForm")) {
    $("#contactForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const store = getStore();
      const inps = $$("input, textarea", e.target);
      const tkt = {
        id: "TKT-" + Math.floor(100 + Math.random() * 900),
        name: inps[0].value,
        email: inps[1].value,
        phone: inps[2].value,
        message: inps[3].value,
        status: "Open",
        date: "Just Now"
      };
      store.tickets.unshift(tkt);
      saveStore(store);
      let emailSent = false;
      if (location.protocol.startsWith("http")) {
        try {
          const r = await fetch("/api/contact", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: tkt.name, email: tkt.email, phone: tkt.phone, message: tkt.message })
          });
          emailSent = r.ok;
        } catch {}
      }
      if (!emailSent && window.SN_FB) { try { await window.SN_FB.submitContactTicket(tkt); } catch {} }
      e.target.reset();
      toast(emailSent ? "Message sent & confirmation email delivered ✓" : "Support ticket saved ✓");
    });
    $("#openGmapBtn")?.addEventListener("click", () => {
      openModal(`<h3>StyleNear Hub — Mangaluru</h3><p class="muted">2nd Floor, StyleNear Hub, MG Road, Mangaluru - 575001</p><img src="images/pages/cmap.jpg" style="width:100%;border-radius:.8rem;margin-top:.8rem">`);
    });
  }

  // ===== 12. SHOP OWNER DASHBOARD (shop-dashboard.html) =====
  if ($("#shopOrdersTable")) {
    function renderShopDash() {
      const store = getStore();
      const myOrders = store.orders;
      $("#shopOrdersTable").innerHTML = `<tr><th>Order #</th><th>Customer</th><th>Amount</th><th>Status</th><th>Action</th></tr>` +
        myOrders.slice(0, 6).map((o) => `
          <tr>
            <td>${esc(o.id)}</td>
            <td>${esc(o.customer)}</td>
            <td>${money(o.amount)}</td>
            <td><span class="st ${statusClass(o.status)}">${esc(o.status)}</span></td>
            <td><button class="btn sm line" data-order-view="${esc(o.id)}">View</button></td>
          </tr>`).join("");
    }

    document.addEventListener("click", (e) => {
      const vBtn = e.target.closest("[data-order-view]");
      if (vBtn) {
        const store = getStore();
        const ord = store.orders.find((o) => o.id === vBtn.dataset.orderView);
        if (!ord) return;
        const modal = openModal(`
          <h3>Order ${ord.id} — ${ord.customer}</h3>
          <p class="muted" style="margin:.4rem 0 1rem">Amount: <b>${money(ord.amount)}</b> • ${ord.payment}</p>
          <label class="field">Update Order Status<select id="newOrdSt"><option>Preparing</option><option>In Transit</option><option>Delivered</option><option>Cancelled</option></select></label>
          <button class="btn wide" id="saveOrdSt">Update Status</button>`);
        $("#newOrdSt", modal).value = ord.status;
        $("#saveOrdSt", modal).addEventListener("click", () => {
          ord.status = $("#newOrdSt", modal).value;
          ord.stClass = statusClass(ord.status);
          saveStore(store);
          closeModal();
          renderShopDash();
          toast(`${ord.id} updated to ${ord.status} ✓`);
        });
      }

      if (e.target.closest("#shopOnlineToggle")) {
        const store = getStore();
        const hub = store.shops.find((s) => s.id === "s1");
        if (hub) {
          hub.active = !hub.active;
          saveStore(store);
          $("#shopOnlineTxt").textContent = hub.active ? "Shop Online" : "Shop Offline";
          toast(hub.active ? "Fashion Hub is now ONLINE 🟢" : "Fashion Hub is now OFFLINE 🔴");
        }
      }

      const qa = e.target.closest("[data-qa]");
      if (qa) {
        const type = qa.dataset.qa;
        if (type === "add") {
          const modal = openModal(`
            <h3>Add New Cloth / Product</h3>
            <p class="muted" style="margin-bottom:.8rem">Submitted products require Admin Approval before going live.</p>
            <form id="addProdForm">
              <label class="field">Product Name *<input id="npName" required placeholder="e.g. Linen Casual Shirt"></label>
              <div class="grid g2" style="gap:.7rem">
                <label class="field">Selling Price (₹) *<input id="npPrice" type="number" required placeholder="1299"></label>
                <label class="field">MRP (₹) *<input id="npMrp" type="number" required placeholder="1999"></label>
              </div>
              <div class="grid g2" style="gap:.7rem">
                <label class="field">Category<select id="npCat"><option>Men's Fashion</option><option>Women's Fashion</option><option>Footwear</option><option>Accessories</option></select></label>
                <label class="field">Stock Qty *<input id="npStock" type="number" required value="15"></label>
              </div>
              <button class="btn wide" type="submit">Submit for Admin Approval →</button>
            </form>`);
          $("#addProdForm", modal).addEventListener("submit", async (ev) => {
            ev.preventDefault();
            const store = getStore();
            const uid = window.SN_FB?.currentUser?.uid || "guest";
            const myShop = store.shops.find((s) => s.ownerUid === uid) || store.shops.find((s) => s.id === "s1") || { id: "s1", name: "Fashion Hub" };
            const newProd = {
              name: $("#npName", modal).value.trim(),
              price: Number($("#npPrice", modal).value),
              mrp: Number($("#npMrp", modal).value),
              stock: Number($("#npStock", modal).value),
              img: "images/p1.jpg",
              modes: myShop.type === "off" ? ["offline", "online"] : ["online"],
              cat: $("#npCat", modal).value,
              shopId: String(myShop.id),
              shop: myShop.name,
              rating: 4.5,
              status: "pending",
              featured: false
            };
            try {
              if (window.SN_FB?.currentUser) {
                const ref = await window.SN_FB.submitPendingCloth(newProd);
                newProd.id = ref?.id || String(Date.now());
              } else {
                newProd.id = String(Date.now());
              }
              store.products.unshift(newProd);
              saveStore(store);
              closeModal();
              toast("Cloth submitted to Firestore! Waiting for Admin approval ✓");
            } catch (err) {
              toast(err.message || "Could not submit cloth");
            }
          });
        } else if (type === "inventory") {
          const store = getStore();
          const myProds = store.products.filter((p) => p.shopId === "s1");
          openModal(`
            <h3>Fashion Hub Inventory</h3>
            <div style="margin-top:.8rem;display:flex;flex-direction:column;gap:.6rem">
              ${myProds.map((p) => `
                <div class="box" style="display:flex;align-items:center;justify-content:space-between;padding:.7rem">
                  <div><b>${p.name}</b><div class="muted">${money(p.price)} • Status: ${p.status}</div></div>
                  <span class="pill ${p.stock < 5 ? "warn" : "green"}">Stock: ${p.stock}</span>
                </div>`).join("")}
            </div>`);
        } else {
          toast(`${qa.dataset.qa} opened`);
        }
      }
    });
    renderShopDash();
  }

  // ===== 13. ADMIN CONTROL CENTER (admin.html — akashkumar906552@gmail.com) =====
  if ($("#adminWorkspace")) {
    let adminTab = "dashboard";

    const STARTER_CATALOG = {
      categories: [
        { id: "c1", name: "Men's Fashion", img: "images/cat-men.jpg" },
        { id: "c2", name: "Women's Fashion", img: "images/cat-women.jpg" },
        { id: "c3", name: "Kids Fashion", img: "images/cat-kids.jpg" },
        { id: "c4", name: "Footwear", img: "images/cat-footwear.jpg" },
        { id: "c5", name: "Accessories", img: "images/cat-accessories.jpg" },
        { id: "c6", name: "Beauty & Care", img: "images/cat-beauty.jpg" },
        { id: "c7", name: "Home & Living", img: "images/cat-home.jpg" },
        { id: "c8", name: "Gifts & More", img: "images/cat-gifts.jpg" }
      ],
      shops: [
        { id: "s0", name: "StyleHub Fashion", owner: "Vikram Rao", mono: "SH", color: "purple", type: "on", rating: 4.6, reviews: "12.5k", dist: 0, delivery: "Fast Delivery (2–5 days)", img: "images/pages/s0.jpg", cats: ["Men", "Women", "Kids"], fullCats: ["Men's Fashion", "Women's Fashion", "Kids Fashion"], active: true, sales: 412000, orders: 910 },
        { id: "s1", name: "Fashion Hub", owner: "Karan Shetty", mono: "FH", color: "dark", type: "off", rating: 4.5, reviews: "8.7k", dist: 1.2, lat: 12.8755, lng: 74.8442, delivery: "1.2 km away", img: "images/pages/s1.jpg", cats: ["Men", "Women", "Accessories"], fullCats: ["Men's Fashion", "Women's Fashion", "Accessories"], active: true, sales: 312400, orders: 842 },
        { id: "s2", name: "Super Style", owner: "Ananya Bhat", mono: "S", color: "dark", type: "on", rating: 4.7, reviews: "15.2k", dist: 0, delivery: "Fast Delivery (2–5 days)", img: "images/pages/s2.jpg", cats: ["Footwear", "Sports", "Casual"], fullCats: ["Footwear"], active: true, sales: 356000, orders: 780 },
        { id: "s3", name: "Trendy Looks", owner: "Meera Pai", mono: "TL", color: "orange", type: "off", rating: 4.4, reviews: "6.3k", dist: 2.1, lat: 12.8662, lng: 74.8610, delivery: "2.1 km away", img: "images/pages/s3.jpg", cats: ["Men", "Women", "Kids"], fullCats: ["Men's Fashion", "Women's Fashion", "Kids Fashion"], active: true, sales: 287300, orders: 721 },
        { id: "s4", name: "Zara Fashion", owner: "Rhea D'Souza", mono: "Z", color: "dark", type: "on", rating: 4.8, reviews: "21.1k", dist: 0, delivery: "Fast Delivery (2–5 days)", img: "images/pages/s4.jpg", cats: ["Men", "Women", "Luxury"], fullCats: ["Men's Fashion", "Women's Fashion"], active: true, sales: 192800, orders: 455 },
        { id: "s5", name: "Style Corner", owner: "Imran Khan", mono: "SC", color: "dark", type: "off", rating: 4.5, reviews: "7.4k", dist: 0.8, lat: 12.8705, lng: 74.8438, delivery: "0.8 km away", img: "images/pages/s5.jpg", cats: ["Men", "Women", "Accessories"], fullCats: ["Men's Fashion", "Women's Fashion", "Accessories"], active: true, sales: 241200, orders: 608 },
        { id: "s6", name: "Fashion First", owner: "Nikhil Kamath", mono: "F", color: "purple", type: "on", rating: 4.6, reviews: "9.8k", dist: 0, delivery: "Fast Delivery (2–5 days)", img: "images/pages/s6.jpg", cats: ["Men", "Women", "Kids"], fullCats: ["Men's Fashion", "Women's Fashion", "Kids Fashion"], active: true, sales: 175400, orders: 390 },
        { id: "s7", name: "Dress Up", owner: "Pooja Hegde", mono: "DU", color: "dark", type: "off", rating: 4.3, reviews: "5.9k", dist: 3.4, lat: 12.8902, lng: 74.8595, delivery: "3.4 km away", img: "images/pages/s7.jpg", cats: ["Men", "Women"], fullCats: ["Men's Fashion", "Women's Fashion"], active: true, sales: 149000, orders: 312 }
      ],
      products: [
        { id: "1", name: "Men's Navy Shirt", price: 999, mrp: 1599, stock: 24, img: "images/p1.jpg", modes: ["online", "offline"], cat: "Men's Fashion", shopId: "s0", shop: "StyleHub Fashion", rating: 4.5, status: "approved", featured: true },
        { id: "2", name: "Printed Purple Dress", price: 1299, mrp: 2199, stock: 18, img: "images/p2.jpg", modes: ["online"], cat: "Women's Fashion", shopId: "s4", shop: "Zara Fashion", rating: 4.7, status: "approved", featured: true },
        { id: "3", name: "White Sneakers", price: 2199, mrp: 3499, stock: 15, img: "images/p3.jpg", modes: ["online", "offline"], cat: "Footwear", shopId: "s2", shop: "Super Style", rating: 4.6, status: "approved", featured: true },
        { id: "4", name: "Men's Green Overshirt", price: 1199, mrp: 1899, stock: 12, img: "images/p4.jpg", modes: ["online", "offline"], cat: "Men's Fashion", shopId: "s1", shop: "Fashion Hub", rating: 4.4, status: "approved", featured: true },
        { id: "5", name: "Pink Summer Dress", price: 1499, mrp: 2499, stock: 20, img: "images/p5.jpg", modes: ["online", "offline"], cat: "Women's Fashion", shopId: "s5", shop: "Style Corner", rating: 4.8, status: "approved", featured: true },
        { id: "6", name: "Classic White Sneakers", price: 2499, mrp: 3999, stock: 10, img: "images/p6.jpg", modes: ["online"], cat: "Footwear", shopId: "s2", shop: "Super Style", rating: 4.7, status: "approved", featured: true },
        { id: "7", name: "Women's White Shirt", price: 899, mrp: 1499, stock: 30, img: "images/p7.jpg", modes: ["online", "offline"], cat: "Women's Fashion", shopId: "s3", shop: "Trendy Looks", rating: 4.5, status: "approved", featured: true },
        { id: "8", name: "Men's Maroon Hoodie", price: 1399, mrp: 2299, stock: 14, img: "images/p8.jpg", modes: ["online", "offline"], cat: "Men's Fashion", shopId: "s6", shop: "Fashion First", rating: 4.6, status: "approved", featured: true }
      ],
      coupons: [
        { code: "STYLE10", type: "flat", value: 250, minOrder: 1000, active: true },
        { code: "LOCAL50", type: "flat", value: 50, minOrder: 300, active: true }
      ]
    };

    async function adminApi(payload) {
      const tok = window.SN_FB ? await window.SN_FB.getIdToken() : null;
      if (!tok || !location.protocol.startsWith("http")) return null;
      try {
        const r = await fetch("/api/admin-catalog", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
          body: JSON.stringify(payload)
        });
        const d = await r.json();
        if (!r.ok) { toast(d.error || "Admin sync error"); return null; }
        return d;
      } catch {
        return null;
      }
    }

    function renderAdmin() {
      const ws = $("#adminWorkspace");
      const isAdm = window.SN_FB?.isAdminUser();
      if (!isAdm) {
        $(".dash-layout")?.classList.add("locked");
        if ($(".dash-side")) $(".dash-side").hidden = true;
        if ($(".dash-topbar")) $(".dash-topbar").hidden = true;
        if ($("#odpLivePill")) $("#odpLivePill").hidden = true;
        ws.innerHTML = `
          <div class="odp-portal">
            <div class="odp-card">
              <svg style="width:3rem;height:2.2rem;color:var(--purple);margin:0 auto .5rem"><use href="#i-hanger"/></svg>
              <div><span class="pill soft">🛡 Verified Admin Access</span></div>
              <h2 style="font-size:1.5rem;margin:.65rem 0 .25rem">Admin Sign-In Required</h2>
              <p class="muted" style="margin-bottom:1.25rem">Sign in with your verified Admin Google account to access StyleNear Control Center.</p>
              <a class="btn wide" href="login.html?return=admin.html">Sign In with Admin Google →</a>
              <a href="index.html" class="muted" style="display:inline-block;margin-top:1rem;font-size:.82rem;font-weight:700">← Back to Storefront</a>
            </div>
          </div>`;
        return;
      }
      $(".dash-layout")?.classList.remove("locked");
      if ($(".dash-side")) $(".dash-side").hidden = false;
      if ($(".dash-topbar")) $(".dash-topbar").hidden = false;
      if ($("#odpLivePill")) {
        $("#odpLivePill").hidden = false;
        $("#odpLivePill").textContent = "● Admin Verified";
      }

      const store = getStore();
      const pendingReqs = store.shopRequests.filter((r) => r.status === "pending");
      const pendingCloths = store.products.filter((p) => p.status === "pending");
      const totalRev = store.orders.reduce((s, o) => s + Number(o.amount || 0), 0);

      $("#admReqBadge").textContent = pendingReqs.length;
      $("#admClothBadge").textContent = pendingCloths.length;
      $("#admOrdBadge").textContent = store.orders.length;

      $$(".dash-side [data-adm-tab]").forEach((b) => b.classList.toggle("on", b.dataset.admTab === adminTab));

      if (adminTab === "dashboard") {
        ws.innerHTML = `
          <div class="box-head" style="margin-bottom:1rem;flex-wrap:wrap">
            <div><h1 style="font-size:1.75rem">Admin Control Center</h1><p class="muted">Verified Google Admin • Live Firestore Control</p></div>
            <div style="display:flex;gap:.6rem;flex-wrap:wrap">
              <button class="btn sm" id="publishStarterBtn">⚡ Publish Starter Catalog to Firestore</button>
              <button class="btn sm line" id="admAddCatBtn">+ Add Category</button>
              <button class="btn sm line" id="admAddShopBtn">+ Add Shop</button>
              <button class="btn sm orange" id="admAddClothBtn">+ Add Cloth</button>
            </div>
          </div>

          <div class="grid g4" style="margin-bottom:1.1rem">
            <div class="kpi-card"><div class="kpi-icon" style="background:#eee5ff">🛍</div><div><span class="muted">Live Orders</span><b>${store.orders.length}</b><small>Real-time</small></div><svg class="kpi-spark" viewBox="0 0 60 24"><polyline points="2,20 14,14 26,16 38,8 50,10 58,4" fill="none" stroke="#5a17d6" stroke-width="2.5" stroke-linecap="round"/></svg></div>
            <div class="kpi-card"><div class="kpi-icon" style="background:#dcf7e8">🏬</div><div><span class="muted">Active Shops</span><b>${store.shops.filter((s) => s.active).length} / ${store.shops.length}</b><small>${pendingReqs.length} pending</small></div><svg class="kpi-spark" viewBox="0 0 60 24"><polyline points="2,18 14,16 26,12 38,11 50,7 58,5" fill="none" stroke="#0f9d63" stroke-width="2.5" stroke-linecap="round"/></svg></div>
            <div class="kpi-card"><div class="kpi-icon" style="background:#ffead8">👕</div><div><span class="muted">Cloths Catalog</span><b>${store.products.filter((p) => p.status === "approved").length} Live</b><small>${pendingCloths.length} pending</small></div><svg class="kpi-spark" viewBox="0 0 60 24"><polyline points="2,19 14,13 26,14 38,9 50,6 58,3" fill="none" stroke="#e85d0c" stroke-width="2.5" stroke-linecap="round"/></svg></div>
            <div class="kpi-card"><div class="kpi-icon" style="background:#eee5ff">₹</div><div><span class="muted">Order Revenue</span><b>${money(totalRev)}</b><small>${store.commissionRate}% fee</small></div><svg class="kpi-spark" viewBox="0 0 60 24"><polyline points="2,21 14,15 26,11 38,12 50,5 58,2" fill="none" stroke="#5a17d6" stroke-width="2.5" stroke-linecap="round"/></svg></div>
          </div>

          <section class="box" style="margin-bottom:1.1rem">
            <div class="box-head"><h3>📊 Platform Sales Overview</h3><span class="pill soft">🟣 Online • 🟠 Offline</span></div>
            <svg viewBox="0 0 600 130" style="width:100%;height:auto">
              <line x1="0" y1="30" x2="600" y2="30" stroke="#efe8fc"/><line x1="0" y1="70" x2="600" y2="70" stroke="#efe8fc"/><line x1="0" y1="110" x2="600" y2="110" stroke="#efe8fc"/>
              <polyline points="20,95 110,70 200,58 300,50 400,56 500,34 580,28" fill="none" stroke="#5a17d6" stroke-width="3.5" stroke-linecap="round"/>
              <polyline points="20,112 110,92 200,98 300,85 400,88 500,66 580,74" fill="none" stroke="#f57c1f" stroke-width="3.5" stroke-linecap="round"/>
            </svg>
          </section>

          <div class="grid g2">
            <section class="box">
              <div class="box-head"><h3>🛒 Live Orders</h3><button class="btn sm line" data-adm-tab="orders">Manage All →</button></div>
              <div class="scroll-table"><table class="sn-table"><tr><th>Order ID</th><th>Customer</th><th>Rider</th><th>Amount</th><th>Status</th></tr>
                ${store.orders.slice(0, 5).map((o) => `<tr><td>${esc(o.id)}</td><td>${esc(o.customer)}</td><td>${esc(o.rider)}</td><td>${money(o.amount)}</td><td><span class="st ${statusClass(o.status)}">${esc(o.status)}</span></td></tr>`).join("") || `<tr><td colspan="5" class="muted">No orders yet.</td></tr>`}
              </table></div>
            </section>
            <section class="box">
              <div class="box-head"><h3>🏬 Shops</h3><button class="btn sm line" data-adm-tab="shops">Control Shops →</button></div>
              <div class="scroll-table"><table class="sn-table"><tr><th>Shop</th><th>Type</th><th>Status</th></tr>
                ${store.shops.slice(0, 5).map((s) => `<tr><td><img class="thumb" src="${esc(s.img)}" alt="">${esc(s.name)}</td><td>${s.type === "off" ? "Nearby" : "Online"}</td><td><span class="st ${s.active ? "delivered" : "cancelled"}">${s.active ? "Active" : "Suspended"}</span></td></tr>`).join("") || `<tr><td colspan="3" class="muted">No shops yet — click Publish Starter Catalog above.</td></tr>`}
              </table></div>
            </section>
          </div>`;
      } else if (adminTab === "categories") {
        const cats = store.categories || [];
        ws.innerHTML = `
          <div class="box-head"><h2>📂 Categories Control (${cats.length})</h2><button class="btn sm" id="admAddCatBtn">+ Add Category</button></div>
          <div class="grid g4">
            ${cats.map((c) => `
              <div class="box" style="text-align:center">
                <img src="${esc(c.img || "images/cat-men.jpg")}" alt="" style="width:5.5rem;height:5.5rem;border-radius:50%;object-fit:cover;margin:0 auto .6rem">
                <b>${esc(c.name)}</b>
                <button class="btn sm line wide" style="margin-top:.6rem;color:var(--danger)" data-del-cat="${esc(c.id)}">Remove</button>
              </div>`).join("") || `<p class="muted">No categories yet.</p>`}
          </div>`;
      } else if (adminTab === "requests") {
        ws.innerHTML = `
          <div class="box-head"><h2>🏬 New Shop Owner Requests (${pendingReqs.length} Pending)</h2></div>
          <div class="grid g2">
            ${store.shopRequests.map((r) => `
              <article class="box">
                <div class="box-head"><h3>${esc(r.shopName)}</h3><span class="st ${statusClass(r.status === "approved" ? "Approved" : r.status === "rejected" ? "Rejected" : "Preparing")}">${esc(String(r.status || "").toUpperCase())}</span></div>
                <p class="muted">Owner: <b>${esc(r.owner)}</b> • ${esc(r.phone)} • ${esc(r.email)}</p>
                <p class="muted" style="margin:.35rem 0">Type: <b>${r.type === "off" ? "Nearby Offline Shop" : "Online Store"}</b> • Area: <b>${esc(r.area)}</b></p>
                <p class="muted" style="margin-bottom:.9rem">GSTIN: <b>${esc(r.gst)}</b> • Requested: ${esc(r.date)}</p>
                ${r.status === "pending" ? `
                  <div style="display:flex;gap:.6rem">
                    <button class="btn sm" data-approve-req="${esc(r.id)}">✓ Approve &amp; Publish Shop</button>
                    <button class="btn sm line" data-reject-req="${esc(r.id)}" style="color:var(--danger)">✕ Reject</button>
                  </div>` : `<span class="muted">Processed</span>`}
              </article>`).join("")}
          </div>`;
      } else if (adminTab === "shops") {
        ws.innerHTML = `
          <div class="box-head"><h2>🏬 All Shops Control (${store.shops.length})</h2><div style="display:flex;gap:.5rem"><button class="btn sm" id="admAddShopBtn">+ Add Shop</button><button class="btn sm line" data-adm-tab="requests">Seller Requests (${pendingReqs.length})</button></div></div>
          <div class="box scroll-table">
            <table class="sn-table">
              <tr><th>Shop</th><th>Owner</th><th>Type</th><th>Orders</th><th>Sales</th><th>Status</th><th>Admin Control</th></tr>
              ${store.shops.map((s) => `
                <tr>
                  <td><img class="thumb" src="${escUrl(s.img)}" alt="">${esc(s.name)}</td>
                  <td>${esc(s.owner)}</td>
                  <td>${s.type === "off" ? "Nearby Shop" : "Online Store"}</td>
                  <td>${Number(s.orders || 0)}</td>
                  <td>${money(s.sales)}</td>
                  <td><span class="st ${s.active ? "delivered" : "cancelled"}">${s.active ? "Active" : "Suspended"}</span></td>
                  <td><button class="btn sm line" data-toggle-shop="${esc(s.id)}">${s.active ? "Suspend" : "Activate"}</button></td>
                </tr>`).join("")}
            </table>
          </div>`;
      } else if (adminTab === "cloths") {
        ws.innerHTML = `
          <div class="box-head"><h2>👕 Cloths &amp; Products Moderation (${store.products.length})</h2><button class="btn sm" id="admAddClothBtn">+ Add Cloth Directly</button></div>
          <div class="box scroll-table">
            <table class="sn-table">
              <tr><th>Cloth</th><th>Shop</th><th>Category</th><th>Price</th><th>Stock</th><th>Status</th><th>Admin Action</th></tr>
              ${store.products.map((p) => `
                <tr>
                  <td><img class="thumb" src="${escUrl(p.img)}" alt="">${esc(p.name)}</td>
                  <td>${esc(p.shop)}</td>
                  <td>${esc(p.cat)}</td>
                  <td>${money(p.price)} <span class="muted" style="text-decoration:line-through">${money(p.mrp)}</span></td>
                  <td>${Number(p.stock || 0)}</td>
                  <td><span class="st ${statusClass(p.status === "approved" ? "Delivered" : p.status === "hidden" ? "Cancelled" : "Preparing")}">${esc(String(p.status || "").toUpperCase())}</span></td>
                  <td style="display:flex;gap:.4rem">
                    ${p.status !== "approved" ? `<button class="btn sm" data-cloth-act="approve" data-pid="${esc(p.id)}">Approve</button>` : `<button class="btn sm line" data-cloth-act="hide" data-pid="${esc(p.id)}">Hide</button>`}
                    <button class="btn sm line" data-cloth-edit="${esc(p.id)}">Edit Price/Stock</button>
                  </td>
                </tr>`).join("")}
            </table>
          </div>`;
      } else if (adminTab === "orders") {
        ws.innerHTML = `
          <div class="box-head"><h2>🛒 Orders, Riders &amp; Returns Control</h2></div>
          <div class="box scroll-table">
            <table class="sn-table">
              <tr><th>Order ID</th><th>Customer</th><th>Payment</th><th>Amount</th><th>Rider</th><th>Status</th><th>Control</th></tr>
              ${store.orders.map((o) => `
                <tr>
                  <td>${esc(o.id)}</td>
                  <td>${esc(o.customer)}${o.returnReq ? `<div style="color:var(--danger);font-size:.74rem">Return: ${esc(o.returnReq)}</div>` : ""}</td>
                  <td>${esc(o.payment)}</td>
                  <td>${money(o.amount)}</td>
                  <td>${esc(o.rider)}</td>
                  <td><span class="st ${statusClass(o.status)}">${esc(o.status)}</span></td>
                  <td><button class="btn sm line" data-adm-ord="${esc(o.id)}">Manage</button></td>
                </tr>`).join("")}
            </table>
          </div>`;
      } else if (adminTab === "coupons") {
        ws.innerHTML = `
          <div class="box-head"><h2>🏷 Coupons &amp; Platform Commission</h2><button class="btn sm" id="addCouponBtn">+ Create Coupon</button></div>
          <div class="grid g2">
            <section class="box">
              <h3>Active Promo Coupons</h3>
              ${store.coupons.map((c, idx) => `
                <div class="cart-item">
                  <div class="cart-item-info"><h4>${esc(c.code)}</h4><div class="meta">Flat ${money(c.value)} OFF • Min Order ${money(c.minOrder)}</div></div>
                  <span class="st ${c.active ? "delivered" : "cancelled"}">${c.active ? "Active" : "Disabled"}</span>
                  <button class="btn sm line" data-toggle-cpn="${idx}">${c.active ? "Disable" : "Enable"}</button>
                </div>`).join("")}
            </section>
            <section class="box">
              <h3>Platform Commission &amp; Delivery Fee</h3>
              <label class="field" style="margin-top:.8rem">Marketplace Commission (%)<input id="commInp" type="number" value="${Number(store.commissionRate || 10)}" min="0" max="40"></label>
              <button class="btn sm" id="saveCommBtn">Save Commission Rate</button>
            </section>
          </div>`;
      } else if (adminTab === "customers") {
        ws.innerHTML = `
          <div class="box-head"><h2>🛡 Customers, Fraud Monitor &amp; Support Tickets</h2></div>
          <div class="grid g2">
            <section class="box scroll-table">
              <h3>Customer Risk &amp; Fraud Monitor</h3>
              <table class="sn-table">
                <tr><th>Customer</th><th>Orders</th><th>Returns</th><th>Risk</th><th>Action</th></tr>
                ${store.customers.map((c) => `
                  <tr>
                    <td>${esc(c.name)}<div class="muted" style="font-size:.74rem">${esc(c.phone)}</div></td>
                    <td>${Number(c.orders || 0)}</td>
                    <td>${Number(c.returns || 0)}</td>
                    <td><span class="st ${c.risk === "Low" ? "delivered" : "cancelled"}">${esc(c.risk)}</span></td>
                    <td><button class="btn sm line" data-block-cust="${esc(c.id)}">${c.blocked ? "Unblock" : "Block COD"}</button></td>
                  </tr>`).join("")}
              </table>
            </section>
            <section class="box">
              <h3>🎧 Support Tickets</h3>
              ${store.tickets.map((t) => `
                <div class="box" style="margin-bottom:.65rem;padding:.8rem">
                  <div style="display:flex;justify-content:space-between"><b>${esc(t.id)} — ${esc(t.name)}</b><span class="st ${t.status === "Resolved" ? "delivered" : "out"}">${esc(t.status)}</span></div>
                  <p class="muted" style="margin:.35rem 0">${esc(t.message)}</p>
                  ${t.status !== "Resolved" ? `<button class="btn sm line" data-resolve-tkt="${esc(t.id)}">Mark Resolved ✓</button>` : ""}
                </div>`).join("")}
            </section>
          </div>`;
      }
    }

    document.addEventListener("click", async (e) => {
      const tabBtn = e.target.closest("[data-adm-tab]");
      if (tabBtn) { adminTab = tabBtn.dataset.admTab; renderAdmin(); return; }

      if (e.target.id === "publishStarterBtn") {
        const btn = $("#publishStarterBtn");
        btn.disabled = true;
        btn.textContent = "Publishing to Firestore...";
        const res = await adminApi({ action: "publish_starter", starter: STARTER_CATALOG });
        if (!res?.ok) {
          btn.disabled = false;
          btn.textContent = "⚡ Publish Starter Catalog to Firestore";
          return;
        }
        const store = getStore();
        store.categories = STARTER_CATALOG.categories;
        store.shops = STARTER_CATALOG.shops;
        store.products = STARTER_CATALOG.products;
        store.coupons = STARTER_CATALOG.coupons;
        saveStore(store);
        renderAdmin();
        toast("Starter Catalog (8 Categories, 8 Shops, 8 Cloths, 2 Coupons) live in Firestore ✓");
        return;
      }

      if (e.target.id === "admAddShopBtn") {
        const modal = openModal(`
          <h3>Add New Shop</h3>
          <form id="admShopForm" style="margin-top:.8rem">
            <label class="field">Shop Name *<input id="asName" required placeholder="e.g. Coastal Wear"></label>
            <div class="grid g2" style="gap:.7rem">
              <label class="field">Owner Name *<input id="asOwner" required placeholder="e.g. Karan Shetty"></label>
              <label class="field">Shop Type<select id="asType"><option value="off">Nearby Shop</option><option value="on">Online Store</option></select></label>
            </div>
            <label class="field">Area / Delivery<input id="asArea" required value="1.2 km away"></label>
            <button class="btn wide">Save Shop to Firestore</button>
          </form>`);
        $("#admShopForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const name = $("#asName", modal).value.trim();
          const type = $("#asType", modal).value;
          const shop = {
            id: "s_" + Date.now(),
            name,
            owner: $("#asOwner", modal).value.trim(),
            mono: name.slice(0, 2).toUpperCase(),
            color: type === "off" ? "orange" : "purple",
            type,
            rating: 4.5,
            reviews: "New",
            dist: type === "off" ? 1.2 : 0,
            delivery: type === "off" ? $("#asArea", modal).value.trim() : "Fast Delivery (2–5 days)",
            img: "images/pages/s1.jpg",
            cats: ["Men", "Women"],
            fullCats: ["Men's Fashion", "Women's Fashion"],
            active: true,
            sales: 0,
            orders: 0
          };
          const res = await adminApi({ action: "save_doc", col: "shops", id: shop.id, data: shop });
          if (!res?.ok) return;
          const store = getStore();
          store.shops.unshift(shop);
          saveStore(store);
          closeModal();
          renderAdmin();
          toast(`${shop.name} added to Firestore ✓`);
        });
        return;
      }

      if (e.target.id === "admAddCatBtn") {
        const modal = openModal(`
          <h3>Add New Category</h3>
          <form id="admCatForm" style="margin-top:.8rem">
            <label class="field">Category Name *<input id="catNameInp" required placeholder="e.g. Ethnic Wear"></label>
            <label class="field">Image Path<input id="catImgInp" value="images/cat-women.jpg" required></label>
            <button class="btn wide">Save Category to Firestore</button>
          </form>`);
        $("#admCatForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const cat = { id: "cat_" + Date.now(), name: $("#catNameInp", modal).value.trim(), img: $("#catImgInp", modal).value.trim() };
          const res = await adminApi({ action: "save_doc", col: "categories", id: cat.id, data: cat });
          if (!res?.ok) return;
          const store = getStore();
          store.categories = store.categories || [];
          store.categories.push(cat);
          saveStore(store);
          closeModal();
          renderAdmin();
          toast(`${cat.name} added to Firestore ✓`);
        });
        return;
      }

      const delCat = e.target.closest("[data-del-cat]");
      if (delCat) {
        const store = getStore();
        store.categories = (store.categories || []).filter((c) => String(c.id) !== String(delCat.dataset.delCat));
        saveStore(store);
        await adminApi({ action: "delete_doc", col: "categories", id: delCat.dataset.delCat });
        renderAdmin();
        toast("Category removed");
        return;
      }

      const ct = e.target.closest("#adminChartTabs button");
      if (ct) {
        $$("#adminChartTabs button").forEach((b) => b.classList.remove("on"));
        ct.classList.add("on");
        $("#adminMetricLabel").textContent = ct.dataset.metric;
      }

      const appReq = e.target.closest("[data-approve-req]");
      if (appReq) {
        const store = getStore();
        const r = store.shopRequests.find((x) => x.id === appReq.dataset.approveReq);
        if (!r) return;
        const tok = window.SN_FB ? await window.SN_FB.getIdToken() : null;
        if (!tok) { toast("Admin sign-in required"); return; }
        appReq.disabled = true;
        appReq.textContent = "Approving...";
        try {
          const resp = await fetch("/api/admin-action", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
            body: JSON.stringify({ action: "approve_shop", targetId: r.id })
          });
          const data = await resp.json();
          if (!resp.ok || !data.ok) throw new Error(data.error || "Approval failed");
          r.status = "approved";
          if (data.shop) store.shops.unshift(data.shop);
          saveStore(store);
          renderAdmin();
          toast(`${r.shopName} approved & seller role assigned ✓`);
        } catch (err) {
          appReq.disabled = false;
          appReq.textContent = "✓ Approve & Publish Shop";
          toast(err.message || "Could not approve shop");
        }
      }

      const rejReq = e.target.closest("[data-reject-req]");
      if (rejReq) {
        const store = getStore();
        const r = store.shopRequests.find((x) => x.id === rejReq.dataset.rejectReq);
        if (r) {
          r.status = "rejected";
          saveStore(store);
          await adminApi({ action: "save_doc", col: "shopRequests", id: r.id, data: { status: "rejected" } });
          renderAdmin();
          toast(`${r.shopName} rejected`);
        }
      }

      const togShop = e.target.closest("[data-toggle-shop]");
      if (togShop) {
        const store = getStore();
        const s = store.shops.find((x) => String(x.id) === String(togShop.dataset.toggleShop));
        if (s) {
          s.active = !s.active;
          saveStore(store);
          await adminApi({ action: "save_doc", col: "shops", id: s.id, data: { active: s.active } });
          renderAdmin();
          toast(`${s.name} ${s.active ? "Activated" : "Suspended"}`);
        }
      }

      const cAct = e.target.closest("[data-cloth-act]");
      if (cAct) {
        const store = getStore();
        const p = store.products.find((x) => String(x.id) === String(cAct.dataset.pid));
        if (p) {
          p.status = cAct.dataset.clothAct === "approve" ? "approved" : "hidden";
          saveStore(store);
          await adminApi({ action: "save_doc", col: "products", id: p.id, data: { status: p.status } });
          renderAdmin();
          toast(`${p.name} is now ${p.status.toUpperCase()} ✓`);
        }
      }

      const cEdit = e.target.closest("[data-cloth-edit]");
      if (cEdit) {
        const store = getStore();
        const p = store.products.find((x) => String(x.id) === String(cEdit.dataset.clothEdit));
        if (!p) return;
        const modal = openModal(`
          <h3>Edit Cloth — ${esc(p.name)}</h3>
          <form id="editClothForm" style="margin-top:.8rem">
            <label class="field">Selling Price (₹)<input id="ecPrice" type="number" value="${p.price}" required></label>
            <label class="field">Stock Qty<input id="ecStock" type="number" value="${p.stock}" required></label>
            <button class="btn wide">Save Changes</button>
          </form>`);
        $("#editClothForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          p.price = Number($("#ecPrice", modal).value);
          p.stock = Number($("#ecStock", modal).value);
          saveStore(store);
          await adminApi({ action: "save_doc", col: "products", id: p.id, data: { price: p.price, stock: p.stock } });
          closeModal();
          renderAdmin();
          toast(`${p.name} updated ✓`);
        });
      }

      if (e.target.id === "admAddClothBtn") {
        const store = getStore();
        const shops = store.shops || [];
        const shopOpts = shops.length
          ? shops.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} (${s.type === "off" ? "Nearby" : "Online"})</option>`).join("")
          : `<option value="s0">StyleHub Fashion (Online)</option>`;
        const catOpts = (store.categories || []).length
          ? store.categories.map((c) => `<option>${esc(c.name)}</option>`).join("")
          : `<option>Men's Fashion</option><option>Women's Fashion</option><option>Footwear</option><option>Kids Fashion</option><option>Accessories</option>`;
        const modal = openModal(`
          <h3>Add Cloth to Platform</h3>
          <form id="admAddForm" style="margin-top:.8rem">
            <label class="field">Cloth Name *<input id="acName" required placeholder="e.g. Denim Jacket"></label>
            <div class="grid g2" style="gap:.7rem">
              <label class="field">Price (₹) *<input id="acPrice" type="number" required value="1499"></label>
              <label class="field">Stock *<input id="acStock" type="number" required value="20"></label>
            </div>
            <label class="field">Category<select id="acCat">${catOpts}</select></label>
            <label class="field">Shop<select id="acShop">${shopOpts}</select></label>
            <label class="field">Image<select id="acImg">
              <option value="images/p1.jpg">images/p1.jpg</option>
              <option value="images/p2.jpg">images/p2.jpg</option>
              <option value="images/p3.jpg">images/p3.jpg</option>
              <option value="images/p4.jpg" selected>images/p4.jpg</option>
              <option value="images/p5.jpg">images/p5.jpg</option>
              <option value="images/p6.jpg">images/p6.jpg</option>
              <option value="images/p7.jpg">images/p7.jpg</option>
              <option value="images/p8.jpg">images/p8.jpg</option>
            </select></label>
            <button class="btn wide">Publish Immediately ✓</button>
          </form>`);
        $("#admAddForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const curStore = getStore();
          const selShopId = $("#acShop", modal).value || "s0";
          const selShop = (curStore.shops || []).find((s) => String(s.id) === String(selShopId));
          const shopModes = selShop ? (selShop.type === "off" ? ["offline", "online"] : ["online"]) : ["online", "offline"];
          const prod = {
            id: String(Date.now()),
            name: $("#acName", modal).value.trim(),
            price: Number($("#acPrice", modal).value),
            mrp: Math.round(Number($("#acPrice", modal).value) * 1.4),
            stock: Number($("#acStock", modal).value),
            img: $("#acImg", modal).value || "images/p4.jpg",
            modes: shopModes,
            cat: $("#acCat", modal).value,
            shopId: selShopId,
            shop: selShop ? selShop.name : "StyleHub Fashion",
            rating: 4.7,
            status: "approved",
            featured: true
          };
          if (!(await adminApi({ action: "save_doc", col: "products", id: prod.id, data: prod }))?.ok) return;
          curStore.products.unshift(prod);
          saveStore(curStore);
          closeModal();
          renderAdmin();
          toast("New cloth published live to Firestore ✓");
        });
      }

      const mngOrd = e.target.closest("[data-adm-ord]");
      if (mngOrd) {
        const store = getStore();
        const o = store.orders.find((x) => x.id === mngOrd.dataset.admOrd);
        if (!o) return;
        const modal = openModal(`
          <h3>Manage Order ${esc(o.id)}</h3>
          <p class="muted" style="margin-bottom:.8rem">${esc(o.customer)} • ${money(o.amount)} • ${esc(o.payment)}</p>
          <label class="field">Assign Rider<select id="aoRider"><option>Arjun</option><option>Rahul</option><option>Vikram</option><option>Unassigned</option></select></label>
          <label class="field">Order Status<select id="aoStat"><option>Preparing</option><option>Shipped</option><option>Out for Delivery</option><option>Delivered</option><option>Cancelled</option></select></label>
          <button class="btn wide" id="aoSave">Save &amp; Notify Customer</button>`);
        $("#aoRider", modal).value = o.rider || "Unassigned";
        $("#aoStat", modal).value = o.status || "Preparing";
        $("#aoSave", modal).addEventListener("click", async () => {
          o.rider = $("#aoRider", modal).value;
          o.status = $("#aoStat", modal).value;
          o.stClass = statusClass(o.status);
          saveStore(store);
          await adminApi({ action: "save_doc", col: "orders", id: o.id, data: { rider: o.rider, status: o.status, stClass: o.stClass } });
          closeModal();
          renderAdmin();
          toast(`${o.id} updated to ${o.status} ✓`);
        });
      }

      if (e.target.id === "addCouponBtn") {
        const modal = openModal(`
          <h3>Create Promo Coupon</h3>
          <form id="cpnForm" style="margin-top:.8rem">
            <label class="field">Coupon Code *<input id="cpCode" required placeholder="FESTIVE200"></label>
            <label class="field">Discount Amount (₹) *<input id="cpVal" type="number" required value="200"></label>
            <label class="field">Min Order (₹) *<input id="cpMin" type="number" required value="999"></label>
            <button class="btn wide">Activate Coupon</button>
          </form>`);
        $("#cpnForm", modal).addEventListener("submit", async (ev) => {
          ev.preventDefault();
          const store = getStore();
          const cpn = { code: $("#cpCode", modal).value.trim().toUpperCase(), type: "flat", value: Number($("#cpVal", modal).value), minOrder: Number($("#cpMin", modal).value), active: true };
          store.coupons.push(cpn);
          saveStore(store);
          await adminApi({ action: "save_doc", col: "coupons", id: cpn.code, data: cpn });
          closeModal();
          renderAdmin();
          toast("New coupon activated in Firestore ✓");
        });
      }

      const togCpn = e.target.closest("[data-toggle-cpn]");
      if (togCpn) {
        const store = getStore();
        const c = store.coupons[Number(togCpn.dataset.toggleCpn)];
        if (c) {
          c.active = !c.active;
          saveStore(store);
          await adminApi({ action: "save_doc", col: "coupons", id: c.code, data: { active: c.active } });
          renderAdmin();
          toast(`Coupon ${c.code} ${c.active ? "Enabled" : "Disabled"}`);
        }
      }

      if (e.target.id === "saveCommBtn") {
        const rate = Number($("#commInp").value || 10);
        if (!(await adminApi({ action: "save_doc", col: "settings", id: "platform", data: { commissionRate: rate } }))?.ok) return;
        const store = getStore();
        store.commissionRate = rate;
        saveStore(store);
        toast(`Commission updated to ${store.commissionRate}% ✓`);
      }

      const blk = e.target.closest("[data-block-cust]");
      if (blk) {
        const store = getStore();
        const c = store.customers.find((x) => x.id === blk.dataset.blockCust);
        if (c) {
          const nextBlocked = !c.blocked;
          if (!(await adminApi({ action: "save_doc", col: "users", id: c.id, data: { codBlocked: nextBlocked } }))?.ok) return;
          c.blocked = nextBlocked;
          saveStore(store);
          renderAdmin();
          toast(`${c.name} COD ${c.blocked ? "Blocked" : "Unblocked"}`);
        }
      }

      const resTkt = e.target.closest("[data-resolve-tkt]");
      if (resTkt) {
        const store = getStore();
        const t = store.tickets.find((x) => x.id === resTkt.dataset.resolveTkt);
        if (t) {
          t.status = "Resolved";
          saveStore(store);
          await adminApi({ action: "save_doc", col: "tickets", id: t.id, data: { status: "Resolved" } });
          renderAdmin();
          toast(`${t.id} resolved ✓`);
        }
      }
    });

    async function initAdmin() {
      if (window.SN_FB?.isAdminUser()) {
        const res = await adminApi({ action: "fetch_all" });
        if (res?.data) {
          const store = getStore();
          Object.assign(store, res.data);
          saveStore(store);
        }
      }
      renderAdmin();
    }

    document.addEventListener("sn:auth", initAdmin);
    document.addEventListener("sn:fbready", initAdmin);
    initAdmin();
  }

  if (window.SN_FB?.currentUser) {
    syncHeaderAuth(window.SN_FB.currentUser, window.SN_FB.role);
  }
  syncBadges();
})();
