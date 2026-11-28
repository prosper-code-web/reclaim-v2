(() => {
  "use strict";

  const CONFIG = window.RECLAIM_CONFIG || {};
  const configured = CONFIG.supabaseUrl && CONFIG.supabaseAnonKey &&
    !CONFIG.supabaseUrl.startsWith("PASTE_") &&
    !CONFIG.supabaseAnonKey.startsWith("PASTE_");

  const client = configured && window.supabase
    ? window.supabase.createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey)
    : null;

  const $ = id => document.getElementById(id);
  let currentUser = null;
  let currentProfile = null;
  let reports = [];
  let claims = [];
  let memberProfiles = [];
  let activePublicProfile = null;
  let homeFilter = "all";
  let browseFilter = "all";
  let selectedReport = null;
  let toastTimer;

  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);

  function toast(message) {
    $("toast").textContent = message;
    $("toast").classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3200);
  }

  function setAuthMessage(message, isError = false) {
    const box = $("authMessage");
    box.textContent = message;
    box.classList.remove("hidden", "error");
    if (isError) box.classList.add("error");
  }

  function showAuthTab(tab) {
    document.querySelectorAll("[data-auth-tab]").forEach(b =>
      b.classList.toggle("active", b.dataset.authTab === tab));
    $("signInForm").classList.toggle("hidden", tab !== "signin");
    $("signUpForm").classList.toggle("hidden", tab !== "signup");
    $("authMessage").classList.add("hidden");
  }

  function showAuth() {
    $("authScreen").classList.remove("hidden");
    $("appScreen").classList.add("hidden");
  }

  function showApp() {
    $("authScreen").classList.add("hidden");
    $("appScreen").classList.remove("hidden");
    const name = currentProfile?.display_name || currentUser?.email?.split("@")[0] || "Member";
    $("sidebarName").textContent = currentUser ? name : "Guest visitor";
    $("sidebarEmail").textContent = currentUser?.email || "Browsing publicly";
    setAvatarElement($("sidebarAvatar"), currentProfile?.avatar_url, name);
    setAvatarElement($("profileBtn"), currentProfile?.avatar_url, name);
    $("profileBtn").classList.toggle("hidden", !currentUser);
    $("accountAction").classList.toggle("hidden", !!currentUser);
  }

  function friendlyError(error) {
    const message = error?.message || "Something went wrong. Please try again.";
    if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
    if (/email not confirmed/i.test(message)) return "Please verify your email before signing in.";
    if (/user already registered/i.test(message)) return "An account already exists with this email. Try signing in.";
    if (/password should be at least/i.test(message)) return "Choose a longer password.";
    return message;
  }

  function setAvatarElement(element, url, name = "Member") {
    if (!element) return;
    element.textContent = name.trim().charAt(0).toUpperCase() || "M";
    element.style.backgroundImage = "";
    element.classList.remove("has-photo");
    if (url) { element.style.backgroundImage = `url("${url}")`; element.classList.add("has-photo"); element.textContent = ""; }
  }

  async function avatarUrl(path) {
    if (!path || !client) return "";
    const { data, error } = await client.storage.from("profile-avatars").createSignedUrl(path, 3600);
    if (error) return "";
    return data.signedUrl;
  }

  async function loadProfile() {
    if (!client || !currentUser) return;
    const { data, error } = await client.from("profiles")
      .select("id, display_name, bio, avatar_path, is_discoverable, created_at").eq("id", currentUser.id).maybeSingle();
    if (error) throw error;
    currentProfile = data;
    if (currentProfile) currentProfile.avatar_url = await avatarUrl(currentProfile.avatar_path);
  }

  async function loadCommunity() {
    if (!client || !currentUser) { memberProfiles = []; return; }
    const { data, error } = await client.from("profiles")
      .select("id, display_name, bio, avatar_path, created_at")
      .eq("is_discoverable", true).order("created_at", { ascending: false });
    if (error) throw error;
    memberProfiles = await Promise.all((data || []).map(async profile => ({...profile, avatar_url: await avatarUrl(profile.avatar_path)})));
  }

  async function loadReports() {
    if (!client) return;
    const { data, error } = await client.from("reports")
      .select("id, user_id, type, item_name, category, event_date, location, description, image_path, status, created_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    reports = data || [];
  }

  async function loadClaims() {
    if (!client) return;
    if (!currentUser) { claims = []; return; }
    const { data, error } = await client.from("claims")
      .select("id, report_id, claimant_id, owner_id, message, status, created_at, reports(item_name, type)")
      .order("created_at", { ascending: false });
    if (error) throw error;
    claims = data || [];
  }

  async function refreshData() {
    try {
      await loadProfile();
      await loadCommunity();
      await loadReports();
      await loadClaims();
      renderAll();
    } catch (error) {
      toast(friendlyError(error));
    }
  }

  async function startSession(session) {
    currentUser = session?.user || null;
    currentProfile = null;
    showApp(); // Guests can browse public reports; accounts are needed for actions.
    await refreshData();
  }

  // Authentication
  $("signInForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!client) return setAuthMessage("Connect your Supabase project first. Follow the setup guide in README.md.", true);
    const button = $("signInForm").querySelector("button[type=submit]");
    button.disabled = true;
    const { data, error } = await client.auth.signInWithPassword({
      email: $("signInEmail").value.trim(),
      password: $("signInPassword").value
    });
    button.disabled = false;
    if (error) return setAuthMessage(friendlyError(error), true);
    await startSession(data.session);
  });

  $("signUpForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!client) return setAuthMessage("Connect your Supabase project first. Follow the setup guide in README.md.", true);
    const button = $("signUpForm").querySelector("button[type=submit]");
    button.disabled = true;
    const { data, error } = await client.auth.signUp({
      email: $("signUpEmail").value.trim(),
      password: $("signUpPassword").value,
      options: { data: { display_name: $("signUpName").value.trim() } }
    });
    button.disabled = false;
    if (error) return setAuthMessage(friendlyError(error), true);
    if (data.session) await startSession(data.session);
    else setAuthMessage("Account created. Check your inbox for the verification email, then return here to sign in.");
  });

  $("forgotPasswordBtn").addEventListener("click", async () => {
    if (!client) return setAuthMessage("Connect Supabase first, then password recovery will work.", true);
    const email = $("signInEmail").value.trim();
    if (!email) return setAuthMessage("Enter your email address first.", true);
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.href
    });
    setAuthMessage(error ? friendlyError(error) : "If an account exists for that email, a password reset link has been sent.");
  });

  $("signOutBtn").addEventListener("click", async () => {
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) return toast(friendlyError(error));
    currentUser = null;
    currentProfile = null;
    reports = [];
    claims = [];
    showApp();
    await refreshData();
  });

  $("accountAction").addEventListener("click", () => {
    showAuth();
    showAuthTab("signin");
  });

  $("profileBtn").addEventListener("click", () => {
    if (!currentUser) return showAuth(), showAuthTab("signin");
    $("profileNameInput").value = currentProfile?.display_name || "";
    $("profileBioInput").value = currentProfile?.bio || "";
    $("profileDiscoverableInput").checked = currentProfile?.is_discoverable !== false;
    $("profileAvatarInput").value = "";
    openModal("profileModal");
  });

  $("profileForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!client || !currentUser) return;
    const display_name = $("profileNameInput").value.trim();
    const bio = $("profileBioInput").value.trim();
    const is_discoverable = $("profileDiscoverableInput").checked;
    const file = $("profileAvatarInput").files[0];
    let avatar_path = currentProfile?.avatar_path || null;
    try {
      if (file) {
        if (file.size > 3 * 1024 * 1024) throw new Error("Choose a profile picture smaller than 3 MB.");
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Use a JPG, PNG or WebP image.");
        const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        const nextPath = `${currentUser.id}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await client.storage.from("profile-avatars").upload(nextPath, file, { upsert: false, contentType: file.type });
        if (uploadError) throw uploadError;
        avatar_path = nextPath;
      }
      const { error } = await client.from("profiles").upsert({ id: currentUser.id, display_name, bio, avatar_path, is_discoverable, updated_at: new Date().toISOString() });
      if (error) throw error;
      if (file && currentProfile?.avatar_path && currentProfile.avatar_path !== avatar_path) await client.storage.from("profile-avatars").remove([currentProfile.avatar_path]);
    } catch (error) { return toast(friendlyError(error)); }
    currentProfile = { ...currentProfile, id: currentUser.id, display_name, bio, avatar_path, is_discoverable, avatar_url: await avatarUrl(avatar_path) };
    await loadCommunity();
    showApp();
    closeModal("profileModal");
    toast("Profile updated.");
  });

  // Navigation and modals
  function openModal(id) { $(id).classList.remove("hidden"); }
  function closeModal(id) { $(id).classList.add("hidden"); }
  document.querySelectorAll("[data-close]").forEach(button =>
    button.addEventListener("click", () => closeModal(button.dataset.close)));
  document.querySelectorAll(".modal-backdrop").forEach(backdrop =>
    backdrop.addEventListener("click", e => {
      if (e.target === backdrop) backdrop.classList.add("hidden");
    }));
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") document.querySelectorAll(".modal-backdrop").forEach(m => m.classList.add("hidden"));
  });

  function navigate(view) {
    const views = ["home", "browse", "my-reports", "claims", "matches", "community", "publicProfile"];
    views.forEach(v => $(v + "View").classList.toggle("hidden", v !== view));
    document.querySelectorAll(".nav-link").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    $("pageCrumb").textContent = ({
      home: "Discover", browse: "Browse reports", "my-reports": "My reports",
      claims: "My claims", matches: "Possible matches", community: "Community members", publicProfile: "Member profile"
    })[view] || "Discover";
    $("sidebar").classList.remove("open");
    if (view === "my-reports") renderMyReports();
    if (view === "claims") renderClaims();
    if (view === "matches") renderMatches();
    if (view === "community") renderCommunity();
  }
  document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => navigate(b.dataset.view)));
  document.querySelectorAll("[data-view-link]").forEach(b => b.addEventListener("click", e => { e.preventDefault(); navigate(b.dataset.viewLink); }));
  document.querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => navigate(b.dataset.go)));
  $("menuBtn").addEventListener("click", () => $("sidebar").classList.toggle("open"));
  $("safetyOpenBtn").addEventListener("click", () => openModal("safetyModal"));
  $("memberSearch").addEventListener("input", renderCommunity);
  $("backToCommunity").addEventListener("click", () => navigate("community"));

  // Report creation and image storage
  let reportType = "lost";
  function setReportType(type) {
    reportType = type;
    $("reportType").value = type;
    $("reportModalTitle").textContent = type === "lost" ? "Report a lost item" : "Report a found item";
    document.querySelectorAll(".type-choice").forEach(b => b.classList.toggle("active", b.dataset.type === type));
  }
  document.querySelectorAll("[data-create]").forEach(b => b.addEventListener("click", () => {
    if (!currentUser) { showAuth(); showAuthTab("signin"); toast("Sign in to create a report."); return; }
    setReportType(b.dataset.create);
    $("reportForm").reset();
    $("itemDate").value = new Date().toISOString().slice(0, 10);
    openModal("reportModal");
  }));
  document.querySelectorAll(".type-choice").forEach(b => b.addEventListener("click", () => setReportType(b.dataset.type)));

  $("reportForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!client || !currentUser) return toast("Please sign in before publishing.");
    const button = $("saveReportBtn");
    button.disabled = true;
    let image_path = null;
    const file = $("itemImage").files[0];

    try {
      if (file) {
        if (file.size > 4 * 1024 * 1024) throw new Error("Please choose an image smaller than 4 MB.");
        if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Use a JPG, PNG or WebP image.");
        const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
        image_path = `${currentUser.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await client.storage.from("report-images").upload(image_path, file, {
          cacheControl: "3600", upsert: false, contentType: file.type
        });
        if (uploadError) throw uploadError;
      }

      const payload = {
        user_id: currentUser.id,
        type: reportType,
        item_name: $("itemName").value.trim(),
        category: $("itemCategory").value,
        event_date: $("itemDate").value,
        location: $("itemLocation").value.trim(),
        description: $("itemDescription").value.trim(),
        image_path,
        status: "open"
      };
      const { error } = await client.from("reports").insert(payload);
      if (error) {
        if (image_path) await client.storage.from("report-images").remove([image_path]);
        throw error;
      }
      closeModal("reportModal");
      $("reportForm").reset();
      await loadReports();
      await loadCommunity();
      renderAll();
      navigate("my-reports");
      toast("Your report is now on the community board.");
    } catch (error) {
      toast(friendlyError(error));
    } finally {
      button.disabled = false;
    }
  });

  // Rendering
  function categoryIcon(category) {
    return ({ Electronics: "◉", Accessories: "◇", Documents: "▤", Clothing: "▱", Books: "▥", Other: "⌑" })[category] || "⌑";
  }
  function imageUrl(path) {
    if (!path || !client) return "";
    const { data } = client.storage.from("report-images").getPublicUrl(path);
    return data.publicUrl;
  }
  function card(report) {
    const photo = imageUrl(report.image_path);
    return `<article class="report-card" data-report-id="${escapeHTML(report.id)}" tabindex="0" role="button">
      <div class="card-art ${escapeHTML((report.category || "other").toLowerCase())}">
        ${photo ? `<img src="${escapeHTML(photo)}" alt="Photo of ${escapeHTML(report.item_name)}" loading="lazy">` : `<span>${categoryIcon(report.category)}</span>`}
        <span class="status-tag ${escapeHTML(report.type)}">${report.type === "lost" ? "Lost" : "Found"}</span>
      </div>
      <div class="card-content"><div class="card-category">${escapeHTML(report.category || "Other")}</div>
      <h3>${escapeHTML(report.item_name)}</h3><p class="card-location">⌖ ${escapeHTML(report.location)}</p>
      <div class="card-bottom"><span>${escapeHTML(report.event_date || "Date not provided")}</span><b>View details ↗</b></div></div>
    </article>`;
  }
  function bindCards(root) {
    root.querySelectorAll("[data-report-id]").forEach(el => {
      const open = () => showDetail(el.dataset.reportId);
      el.addEventListener("click", open);
      el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  }
  function filterReports(query, type, category = "all") {
    const q = query.trim().toLowerCase();
    return reports.filter(r =>
      (type === "all" || r.type === type) &&
      (category === "all" || r.category === category) &&
      (!q || [r.item_name, r.location, r.category, r.description].join(" ").toLowerCase().includes(q))
    );
  }
  function renderHome() {
    const list = filterReports($("homeSearch").value, homeFilter).slice(0, 6);
    $("homeReports").innerHTML = list.map(card).join("");
    $("homeEmpty").classList.toggle("hidden", list.length > 0);
    bindCards($("homeReports"));
  }
  function renderBrowse() {
    const list = filterReports($("browseSearch").value, browseFilter, $("categoryFilter").value);
    $("browseCount").textContent = `${list.length} ${list.length === 1 ? "report" : "reports"} found`;
    $("browseReports").innerHTML = list.map(card).join("");
    $("browseEmpty").classList.toggle("hidden", list.length > 0);
    bindCards($("browseReports"));
  }
  function renderMyReports() {
    const mine = reports.filter(r => r.user_id === currentUser?.id);
    $("myReportCount").textContent = mine.length;
    $("statAll").textContent = mine.length;
    $("statLost").textContent = mine.filter(r => r.type === "lost").length;
    $("statFound").textContent = mine.filter(r => r.type === "found").length;
    $("myReports").innerHTML = mine.map(card).join("");
    $("myEmpty").classList.toggle("hidden", mine.length > 0);
    bindCards($("myReports"));
  }
  function renderClaims() {
    const rows = claims.map(c => {
      const isOwner = c.owner_id === currentUser?.id;
      return `<article class="list-card"><div><span class="eyebrow">${isOwner ? "CLAIM ON YOUR REPORT" : "YOUR SUBMITTED CLAIM"}</span><h3>${escapeHTML(c.reports?.item_name || "Item report")}</h3><p>${escapeHTML(c.message)}</p><small>${new Date(c.created_at).toLocaleString()}</small></div><div class="claim-controls"><span class="claim-status ${escapeHTML(c.status)}">${escapeHTML(c.status)}</span>${isOwner && c.status === "pending" ? `<button class="small-button" data-claim-action="approved" data-claim-id="${escapeHTML(c.id)}">Approve</button><button class="small-button danger" data-claim-action="rejected" data-claim-id="${escapeHTML(c.id)}">Decline</button>` : ""}</div></article>`;
    }).join("");
    $("claimsList").innerHTML = rows;
    $("claimsEmpty").classList.toggle("hidden", claims.length > 0);
    $("claimsList").querySelectorAll("[data-claim-action]").forEach(b => b.addEventListener("click", () => updateClaim(b.dataset.claimId, b.dataset.claimAction)));
  }
  async function updateClaim(id, status) {
    const { error } = await client.from("claims").update({ status }).eq("id", id);
    if (error) return toast(friendlyError(error));
    await loadClaims();
    renderClaims();
    toast(`Claim ${status}.`);
  }
  function renderMatches() {
    const mine = reports.filter(r => r.user_id === currentUser?.id);
    const pairs = [];
    mine.forEach(m => reports.filter(r => r.user_id !== currentUser.id && r.type !== m.type).forEach(other => {
      let score = 0;
      const words = m.item_name.toLowerCase().split(/\W+/).filter(w => w.length > 2);
      words.forEach(w => { if (other.item_name.toLowerCase().includes(w)) score += 25; });
      if (m.category === other.category) score += 25;
      if (m.location.toLowerCase() === other.location.toLowerCase()) score += 25;
      else if (m.location.toLowerCase().split(/\W+/).some(w => w.length > 3 && other.location.toLowerCase().includes(w))) score += 10;
      if (score >= 25) pairs.push({ m, other, score: Math.min(score, 95) });
    }));
    pairs.sort((a,b) => b.score-a.score);
    $("matchesList").innerHTML = pairs.map(p => `<article class="list-card match-card"><div><span class="eyebrow">${p.score}% DETAIL SIMILARITY</span><h3>${escapeHTML(p.m.item_name)} ↔ ${escapeHTML(p.other.item_name)}</h3><p>Your ${p.m.type} report may relate to this community ${p.other.type} report.</p><small>${escapeHTML(p.other.location)}</small></div><button class="small-button" data-match-id="${escapeHTML(p.other.id)}">Review report</button></article>`).join("");
    $("matchesEmpty").classList.toggle("hidden", pairs.length > 0);
    $("matchesList").querySelectorAll("[data-match-id]").forEach(b => b.addEventListener("click", () => showDetail(b.dataset.matchId)));
  }
  function renderCommunity() {
    const q = ($("memberSearch").value || "").trim().toLowerCase();
    const people = memberProfiles.filter(p => (p.display_name || "").toLowerCase().includes(q));
    $("communityMembers").innerHTML = people.map(p => `<button class="member-card" data-member-id="${escapeHTML(p.id)}"><span class="member-avatar ${p.avatar_url ? "has-photo" : ""}" style="${p.avatar_url ? `background-image:url('${escapeHTML(p.avatar_url)}')` : ""}">${p.avatar_url ? "" : escapeHTML((p.display_name || "M").charAt(0).toUpperCase())}</span><strong>${escapeHTML(p.display_name || "Community member")}</strong><small>Reclaim member</small></button>`).join("");
    $("communityEmpty").classList.toggle("hidden", people.length > 0);
    $("communityMembers").querySelectorAll("[data-member-id]").forEach(b => b.addEventListener("click", () => openPublicProfile(b.dataset.memberId)));
  }

  function openPublicProfile(id) {
    const person = memberProfiles.find(p => p.id === id);
    if (!person || !currentUser) return;
    activePublicProfile = person;
    const personReports = reports.filter(r => r.user_id === id && r.status === "open");
    $("publicProfileContent").innerHTML = `<section class="public-profile-card"><div class="public-profile-top"><span class="member-avatar large ${person.avatar_url ? "has-photo" : ""}" style="${person.avatar_url ? `background-image:url('${escapeHTML(person.avatar_url)}')` : ""}">${person.avatar_url ? "" : escapeHTML((person.display_name || "M").charAt(0).toUpperCase())}</span><div><span class="eyebrow">RECLAIM COMMUNITY MEMBER</span><h1>${escapeHTML(person.display_name || "Community member")}</h1><p>${person.created_at ? `Member since ${new Date(person.created_at).toLocaleDateString()}` : "Community member"}</p></div></div><p class="member-bio">${escapeHTML(person.bio || "This member hasn't added a bio yet.")}</p></section><div class="section-heading"><div><span class="eyebrow">COMMUNITY ACTIVITY</span><h2>Public reports</h2></div><span class="result-count">${personReports.length} open reports</span></div><div class="report-grid">${personReports.map(card).join("")}</div>${personReports.length ? "" : `<div class="empty-state">No open reports from this member right now.</div>`}`;
    navigate("publicProfile");
    bindCards($("publicProfileContent"));
  }

  function renderAll() {
    renderHome();
    renderBrowse();
    renderMyReports();
    renderClaims();
    renderMatches();
    renderCommunity();
  }

  // Report detail and private claim workflow
  function showDetail(id) {
    selectedReport = reports.find(r => r.id === id);
    if (!selectedReport) return;
    const r = selectedReport;
    const own = r.user_id === currentUser?.id;
    const photo = imageUrl(r.image_path);
    $("detailContent").innerHTML = `
      ${photo ? `<img class="detail-photo" src="${escapeHTML(photo)}" alt="Photo of ${escapeHTML(r.item_name)}">` : `<div class="detail-placeholder">${categoryIcon(r.category)}</div>`}
      <span class="status-tag ${escapeHTML(r.type)}">${r.type === "lost" ? "Lost item" : "Found item"}</span>
      <span class="eyebrow detail-eyebrow">${escapeHTML(r.category)}</span><h2 id="detailTitle">${escapeHTML(r.item_name)}</h2>
      <p class="detail-description">${escapeHTML(r.description || "No extra details were provided.")}</p>
      <div class="detail-facts"><div><small>LOCATION</small><strong>${escapeHTML(r.location)}</strong></div><div><small>DATE</small><strong>${escapeHTML(r.event_date || "Not specified")}</strong></div><div><small>REPORT TYPE</small><strong>${escapeHTML(r.type)}</strong></div></div>
      <p class="upload-help">Ownership is not verified by this listing. Arrange any handover in a public, supervised place.</p>
      ${own ? `<button class="secondary-button full" id="closeReportBtn">Mark report resolved</button>` : r.type === "found" ? `<button class="primary-button full" id="claimItemBtn">I think this is mine →</button>` : `<button class="secondary-button full" id="foundItemBtn">I may have found this</button>`}
    `;
    openModal("detailModal");
    $("claimItemBtn")?.addEventListener("click", () => {
      if (!currentUser) { closeModal("detailModal"); showAuth(); showAuthTab("signin"); toast("Sign in to submit a claim."); return; }
      $("claimReportId").value = r.id;
      $("claimForm").reset();
      $("claimReportId").value = r.id;
      closeModal("detailModal");
      openModal("claimModal");
    });
    $("foundItemBtn")?.addEventListener("click", () => toast("If you found this item, create a found-item report and mention the relevant location."));
    $("closeReportBtn")?.addEventListener("click", () => resolveReport(r.id));
  }
  async function resolveReport(id) {
    const { error } = await client.from("reports").update({ status: "resolved" }).eq("id", id);
    if (error) return toast(friendlyError(error));
    closeModal("detailModal");
    await loadReports();
    renderAll();
    toast("Report marked as resolved.");
  }
  $("claimForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!currentUser || !selectedReport) { closeModal("claimModal"); showAuth(); showAuthTab("signin"); return; }
    const reportId = $("claimReportId").value;
    const button = $("submitClaimBtn");
    button.disabled = true;
    const { error } = await client.from("claims").insert({
      report_id: reportId,
      claimant_id: currentUser.id,
      owner_id: selectedReport.user_id,
      message: $("claimMessage").value.trim()
    });
    button.disabled = false;
    if (error) return toast(friendlyError(error));
    closeModal("claimModal");
    await loadClaims();
    renderClaims();
    toast("Claim sent to the report owner.");
  });

  // Search controls
  $("homeSearch").addEventListener("input", renderHome);
  $("browseSearch").addEventListener("input", renderBrowse);
  $("categoryFilter").addEventListener("change", renderBrowse);
  document.querySelectorAll("[data-home-filter]").forEach(b => b.addEventListener("click", () => {
    homeFilter = b.dataset.homeFilter;
    document.querySelectorAll("[data-home-filter]").forEach(x => x.classList.toggle("active", x === b));
    renderHome();
  }));
  document.querySelectorAll("[data-browse-filter]").forEach(b => b.addEventListener("click", () => {
    browseFilter = b.dataset.browseFilter;
    document.querySelectorAll("[data-browse-filter]").forEach(x => x.classList.toggle("active", x === b));
    renderBrowse();
  }));

  // Start-up
  async function init() {
    document.querySelectorAll("[data-auth-tab]").forEach(b => b.addEventListener("click", () => showAuthTab(b.dataset.authTab)));
    if (!client) {
      showAuth();
      setAuthMessage("Setup needed: create a Supabase project, run supabase-schema.sql, then add your project URL and publishable key to config.js.");
      return;
    }
    const { data: { session } } = await client.auth.getSession();
    await startSession(session);
    client.auth.onAuthStateChange((_event, session) => {
      // Defer data work outside the auth callback to avoid locking the Supabase client.
      setTimeout(() => startSession(session), 0);
    });
  }
  init();
})();
