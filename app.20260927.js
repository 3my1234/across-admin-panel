const DEFAULT_API_URL = "https://api.atlxpres.com";
// A fast session response can arrive before later deferred feature scripts.
// Initial loading must use their installed tab handlers after parsing finishes.
const adminWorkspaceReady = (document.readyState === "complete" ? Promise.resolve() :
  new Promise(resolve => document.addEventListener("DOMContentLoaded", resolve, { once: true }))).then(installFirstLoadCover);

// A page is shown only once its own fresh data has arrived, so an admin never sees
// an empty, half-built or old page first. This applies to the first visit to each
// page per sign-in; later refreshes update in place. Never covers for more than 6 s.
const loadedPanels = new Set();
function coverPanelUntil(tab, work) {
  const panel = document.querySelector(`.tab-panel[data-panel="${tab}"]`);
  if (!panel || loadedPanels.has(tab)) return work;
  panel.classList.add("panel-loading");
  panel.setAttribute("aria-busy", "true");
  const uncover = () => { panel.classList.remove("panel-loading"); panel.removeAttribute("aria-busy"); };
  const timer = setTimeout(uncover, 6000);
  return Promise.resolve(work).then((value) => { loadedPanels.add(tab); return value; }).finally(() => { clearTimeout(timer); uncover(); });
}
// Runs after every feature script has added its page loaders, so it wraps them all.
function installFirstLoadCover() {
  const inner = loadTabData;
  loadTabData = (tab, options) => coverPanelUntil(tab, Promise.resolve().then(() => inner(tab, options)));
}
// Sign-in and reopen: keep one calm "Opening your dashboard" screen until the role's
// pages are set and the first page has its data, then show everything at once.
async function openDashboard() {
  const root = document.documentElement;
  root.classList.add("admin-opening");
  renderSession();
  const timer = setTimeout(() => root.classList.remove("admin-opening"), 6000);
  try {
    await loadDashboard({ force: true });
  } catch (error) {
    if (error?.status === 401) throw error;
    showListError(state.activeTab, error);
  } finally {
    clearTimeout(timer);
    root.classList.remove("admin-opening");
  }
}

function resolveSavedApiUrl() {
  const saved = localStorage.getItem("across.admin.apiUrl");
  if (!saved) return DEFAULT_API_URL;
  try {
    const parsed = new URL(saved);
    const localDevelopmentHost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname.startsWith("10.") || parsed.hostname.startsWith("192.168.");
    if ((parsed.protocol === "http:" || parsed.protocol === "https:") && (parsed.hostname === "api.atlxpres.com" || localDevelopmentHost)) {
      return saved.replace(/\/$/, "");
    }
  } catch {}
  localStorage.setItem("across.admin.apiUrl", DEFAULT_API_URL);
  return DEFAULT_API_URL;
}

﻿const state = {
  apiUrl: resolveSavedApiUrl(),
  token: localStorage.getItem("across.admin.token") || "",
  adminId: localStorage.getItem("across.admin.adminId") || "",
  role: localStorage.getItem("across.admin.role") || "",
  fullName: localStorage.getItem("across.admin.fullName") || "",
  products: [],
  batches: [],
  admins: [],
  users: [],
  orders: [],
  transactions: [],
  listViews: Object.fromEntries(
    ["admins", "users", "orders", "batches", "transactions"].map((name) => [
      name,
      { query: "", cursor: "", total: 0, hasMore: false, loading: false, requestSeq: 0 }
    ])
  ),
  productSearch: "",
  productPage: { cursor: "", total: 0, hasMore: false, loading: false, requestSeq: 0 },
  activeTab: ["orders", "transactions", "merchant-fulfillments"].includes(localStorage.getItem("across.admin.activeTab")) ? "overview" : localStorage.getItem("across.admin.activeTab") || "overview",
  resetAdminTarget: null,
  activityCursor: "",
  activityItems: [],
  supportTickets: [],
  activityTimer: null
};

const $ = (id) => document.getElementById(id);
const CACHE_TTL_MS = 5 * 60 * 1000;
const setText = (id, value) => {
  const element = $(id);
  if (element) element.textContent = value;
};
const categoryPrefixes = {
  "Mobile Devices": "MOB",
  Laptops: "LAP",
  Accessories: "ACC",
  "Male Clothes": "MCL",
  "Female Clothes": "FCL",
  Shoes: "SHO",
  Beauty: "BEA",
  Home: "HOM",
  Electronics: "ELC",
  Kids: "KID"
};

$("apiUrl").value = state.apiUrl;
renderSession({ restoring: Boolean(state.token) });

if (state.token) {
  restoreSession();
}

$("togglePassword").addEventListener("click", () => {
  const input = $("password");
  input.type = input.type === "password" ? "text" : "password";
  $("togglePassword").textContent = input.type === "password" ? "Show" : "Hide";
});
const createAdminPasswordInput = document.querySelector("#adminForm input[name='password']");
const toggleAdminPassword = $("toggleAdminPassword");
if (createAdminPasswordInput && toggleAdminPassword) {
  toggleAdminPassword.addEventListener("click", () => {
    createAdminPasswordInput.type = createAdminPasswordInput.type === "password" ? "text" : "password";
    toggleAdminPassword.textContent = createAdminPasswordInput.type === "password" ? "Show" : "Hide";
  });
}

$("loginButton").addEventListener("click", async () => {
  state.apiUrl = $("apiUrl").value.replace(/\/$/, "");
  localStorage.setItem("across.admin.apiUrl", state.apiUrl);
  setText("authError", "");
  try {
    const data = await request("/api/v1/admin/login", {
      method: "POST",
      body: {
        email: $("email").value,
        password: $("password").value
      },
      auth: false
    });
    state.token = data.access_token;
    state.adminId = data.admin_id || "";
    state.role = data.role || "";
    state.fullName = data.full_name || "";
    localStorage.setItem("across.admin.token", state.token);
    localStorage.setItem("across.admin.adminId", state.adminId);
    localStorage.setItem("across.admin.role", state.role);
    localStorage.setItem("across.admin.fullName", state.fullName);
    hydrateAdminCache();
    initializeAdminDrafts();
    await openDashboard();
    startAdminActivityPolling();
  } catch (error) {
    setText("authError", error.message);
  }
});

$("refreshButton").addEventListener("click", () => loadDashboard({ force: true }));
$("logoutButton").addEventListener("click", logout);
$("adminNotificationButton")?.addEventListener("click", () => {
  $("adminNotificationPanel")?.classList.toggle("hidden");
});
$("clearAdminNotifications")?.addEventListener("click", async () => {
  try {
    await request("/api/v1/admin/activity/read-all", { method: "PATCH" });
    state.activityItems = state.activityItems.map((item) => ({ ...item, is_read: true }));
    renderAdminNotifications();
  } catch (error) {
    if (error.status === 401) logout();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.token) { void pollAdminActivity(); void refreshVisibleAdminPage(); }
});
$("reloadProductsButton").addEventListener("click", () => loadProducts({ reset: true }));
$("reloadBatchesButton").addEventListener("click", loadBatches);
$("reloadAdminsButton").addEventListener("click", loadAdminDirectory);
$("productSearch").addEventListener("input", debounce(() => {
  state.productSearch = $("productSearch").value.trim();
  loadProducts({ reset: true }).catch((error) => setText("catalogStatus", error.message));
}, 250));
$("showMoreProductsButton").addEventListener("click", () => {
  loadProducts({ append: true }).catch((error) => setText("catalogStatus", error.message));
});
$("collapseProductsButton").addEventListener("click", () => {
  loadProducts({ reset: true }).catch((error) => setText("catalogStatus", error.message));
  document.querySelector("[data-panel='products']")?.scrollIntoView({ block: "start" });
});
for (const name of ["admins", "users", "orders", "batches", "transactions"]) {
  const input = $(`${name}Search`);
  input?.addEventListener("input", debounce(() => {
    state.listViews[name].query = input.value.trim();
    loadNamedList(name, { reset: true }).catch((error) => showListError(name, error));
  }, 250));
}
document.querySelectorAll("[data-list-toggle]").forEach((button) => {
  button.addEventListener("click", () => {
    const name = button.dataset.listToggle;
    const view = state.listViews[name];
    const reset = !view.hasMore && state[name].length > 25;
    loadNamedList(name, { append: !reset, reset }).catch((error) => showListError(name, error));
  });
});
$("closeEditDialog").addEventListener("click", closeEditDialog);
$("cancelEditButton").addEventListener("click", closeEditDialog);
$("editProductForm").addEventListener("submit", saveProductEdits);
$("editProductForm").elements.image_urls.addEventListener("input", () => {
  renderEditImagePreview(parseImageUrls($("editProductForm").elements.image_urls.value));
});
$("closeBatchDialog").addEventListener("click", closeBatchDialog);
$("cancelBatchButton").addEventListener("click", closeBatchDialog);
$("editBatchForm").addEventListener("submit", saveBatchEdits);
$("closeBatchTransitionDialog").addEventListener("click", closeBatchTransitionDialog);
$("cancelBatchTransitionButton").addEventListener("click", closeBatchTransitionDialog);
$("batchTransitionForm").addEventListener("submit", submitBatchTransition);
$("closeManifestExceptionDialog").addEventListener("click", closeManifestExceptionDialog);
$("cancelManifestExceptionButton").addEventListener("click", closeManifestExceptionDialog);
$("manifestExceptionForm").addEventListener("submit", submitManifestException);
$("closeResetAdminDialog").addEventListener("click", closeResetAdminDialog);
$("cancelResetAdminButton").addEventListener("click", closeResetAdminDialog);
$("resetAdminForm").addEventListener("submit", saveResetAdminPassword);
$("paymentReconciliationForm")?.addEventListener("submit", reconcileFlutterwavePayment);
const resetAdminPasswordInput = document.querySelector("#resetAdminForm input[name='password']");
const toggleResetAdminPassword = $("toggleResetAdminPassword");
if (resetAdminPasswordInput && toggleResetAdminPassword) {
  toggleResetAdminPassword.addEventListener("click", () => {
    resetAdminPasswordInput.type = resetAdminPasswordInput.type === "password" ? "text" : "password";
    toggleResetAdminPassword.textContent = resetAdminPasswordInput.type === "password" ? "Show" : "Hide";
  });
}

document.querySelectorAll(".nav-item").forEach((button) => {
  button.addEventListener("click", () => {
    setActiveTab(button.dataset.tab);
    loadTabData(button.dataset.tab).catch((error) => showListError(button.dataset.tab, error));
  });
});

setActiveTab(state.activeTab, { persist: false });

document.querySelectorAll(".mobile-nav-item").forEach((button) => {
  button.addEventListener("click", () => {
    setActiveTab(button.dataset.tab);
    loadTabData(button.dataset.tab).catch((error) => showListError(button.dataset.tab, error));
  });
});

const productForm = $("productForm");
productForm.elements.title.addEventListener("input", updateSkuPreview);
productForm.elements.category.addEventListener("change", updateSkuPreview);

function validateProductPricing(form) {
  const regularPrice = Number(form.get("local_selling_price") || 0);
  const originalPrice = Number(form.get("compare_at_price") || 0);
  const isFlashSale = form.get("is_flash_sale") === "on";
  const flashPrice = Number(form.get("flash_sale_price") || 0);
  if (regularPrice <= 0) throw new Error("Regular selling price must be greater than zero.");
  if (originalPrice > 0 && originalPrice <= regularPrice) {
    throw new Error("Original price must be higher than the regular selling price.");
  }
  if (isFlashSale && (flashPrice <= 0 || flashPrice >= regularPrice)) {
    throw new Error("Flash sale price must be greater than zero and lower than the regular selling price.");
  }
  return { regularPrice, originalPrice, isFlashSale, flashPrice };
}

$("productForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const submitButton = formElement.querySelector('button[type="submit"], button:not([type])');
  const form = new FormData(formElement);
  setText("productStatus", "");
  if (submitButton) submitButton.disabled = true;
  try {
    const pricing = validateProductPricing(form);
    const category = String(form.get("category") || "").trim();
    const imageUrls = String(form.get("image_urls") || "")
      .split("\n")
      .map((url) => url.trim())
      .filter(Boolean);
    const uploadedUrls = await uploadProductImages(form.getAll("image_files").filter((file) => file instanceof File && file.size > 0));
    const product = await request("/api/v1/admin/products", {
      method: "POST",
      body: {
        sku: String(form.get("sku") || "").trim(),
        title: form.get("title"),
        description: form.get("description"),
        category_path: category ? [category] : [],
        local_selling_price: pricing.regularPrice,
        compare_at_price: pricing.originalPrice,
        cost_price_rmb: Number(form.get("cost_price_rmb") || 0),
        exchange_rate_snapshot: Number(form.get("exchange_rate_snapshot") || 1),
        inventory_count: Number(form.get("inventory_count") || 0),
		is_flash_sale: pricing.isFlashSale,
		flash_sale_price: pricing.flashPrice,
        image_urls: [...uploadedUrls, ...imageUrls],
        factory_name: form.get("factory_name"),
        factory_location: form.get("factory_location")
      }
    });
    formElement.reset();
    clearFormDraft(formElement);
    updateSkuPreview();
    $("productStatus").className = "success";
    setText("productStatus", `Product added with SKU ${product.sku}. It will appear in the mobile catalog on refresh.`);
    await loadProducts({ reset: true });
  } catch (error) {
    $("productStatus").className = "error";
    setText("productStatus", error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
});

$("adminForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if(!isSuperAdmin())return;
  const formElement = event.currentTarget;
  const submit=formElement.querySelector("button:not([type=button])");if(submit?.disabled)return;if(submit)submit.disabled=true;
  const form = new FormData(formElement);
  setText("adminStatus", "");
  try {
    await request("/api/v1/admin/admins", {
      method: "POST",
      body: {
        full_name: form.get("full_name"),
        email: form.get("email"),
        password: form.get("password"),
        role: form.get("role")
      }
    });
    formElement.reset();
    formElement.elements.role.dispatchEvent(new Event("change"));
    clearFormDraft(formElement);
    await loadAdminDirectory();
    $("adminStatus").className = "success";
    setText("adminStatus", "Admin created. They can sign in with their email and password.");
  } catch (error) {
    $("adminStatus").className = "error";
    setText("adminStatus", error.message);
  } finally { if(submit)submit.disabled=false; }
});

async function loadDashboard({ force = false } = {}) {
  await adminWorkspaceReady;
  if (!window.AtlAdminWorkspace) throw new Error("The admin interface could not load. Reload this page to retry.");
  const results = await Promise.allSettled([
    allowedTabsForRole().includes("overview") ? loadOverview({force}) : Promise.resolve(),
    loadTabData(state.activeTab, { force })
  ]);
  const failure = results.find((result) => result.status === "rejected");
  if (failure) throw failure.reason;
}

let visibleAdminRefreshing = false;
async function refreshVisibleAdminPage() {
  if (!state.token || state.activeTab === "analytics" || document.hidden || visibleAdminRefreshing || window.AtlProviderDocumentReview?.isOpen() || document.querySelector("dialog[open]") || document.activeElement?.matches("input,textarea,select")) return;
  visibleAdminRefreshing = true;
  try { await loadTabData(state.activeTab, {force: true}); if (state.activeTab === "support" && currentTicketId) await openTicketView(currentTicketId, $("ticketSubject").textContent); }
  catch(error) { showListError(state.activeTab,error); }
  finally { visibleAdminRefreshing = false; }
}

function startAdminActivityPolling() {
  stopAdminActivityPolling();
  state.activityItems = [];
  state.activityCursor = "";
  renderAdminNotifications();
  void pollAdminActivity();
  state.activityTimer = window.setInterval(() => {
    if (document.visibilityState === "visible") { void pollAdminActivity(); void refreshVisibleAdminPage(); }
  }, 12000);
}

function stopAdminActivityPolling() {
  if (state.activityTimer) window.clearInterval(state.activityTimer);
  state.activityTimer = null;
}

async function pollAdminActivity() {
  if (!state.token || !["super_admin","catalog_admin","support_admin"].includes(state.role)) return;
  const isInitialLoad = !state.activityCursor;
  const query = state.activityCursor ? `?limit=25&cursor=${encodeURIComponent(state.activityCursor)}` : "?limit=25";
  try {
    const result = await request(`/api/v1/admin/activity${query}`);
    const events = Array.isArray(result.events) ? result.events : [];
    if (result.cursor) {
      state.activityCursor = result.cursor;
    }
    if (isInitialLoad) {
      state.activityItems = events.slice(0, 50);
    } else if (events.length) {
      const known = new Set(state.activityItems.map((item) => item.id));
      const fresh = events.filter((item) => !known.has(item.id));
      state.activityItems = [...fresh.reverse(), ...state.activityItems].slice(0, 50);
    }
    renderAdminNotifications();
    if (!isInitialLoad && events.length) {
      await Promise.allSettled([allowedTabsForRole().includes("overview")?loadOverview():Promise.resolve(), state.activeTab === "analytics" || window.AtlProviderDocumentReview?.isOpen() ? Promise.resolve() : loadTabData(state.activeTab, { force: true })]);
    }
  } catch (error) {
    if (error.status === 401) logout();
  }
}

function renderAdminNotifications() {
  const unreadCount = state.activityItems.filter((item) => !item.is_read).length;
  const badge = $("adminNotificationBadge");
  if (badge) {
    badge.textContent = String(Math.min(unreadCount, 99));
    badge.classList.toggle("hidden", unreadCount === 0);
  }
  const list = $("adminNotificationList");
  if (!list) return;
  list.replaceChildren();
  if (!state.activityItems.length) {
    const empty = document.createElement("p");
    empty.className = "muted notification-empty";
    empty.textContent = "No operational activity yet.";
    list.appendChild(empty);
    return;
  }
  state.activityItems.forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `notification-item${item.is_read ? " is-read" : " is-unread"}`;
    const title = document.createElement("strong");
    title.textContent = item.batch_code || "Batch update";
    const detail = document.createElement("span");
    detail.textContent = `${String(item.status || item.event_type || "updated").replaceAll("_", " ")}${item.notes ? ` · ${item.notes}` : ""}`;
    const when = document.createElement("small");
    when.textContent = new Date(item.created_at).toLocaleString();
    button.append(title, detail, when);
    button.addEventListener("click", async () => {
      $("adminNotificationPanel")?.classList.add("hidden");
      const support=item.event_type==="support_ticket_created";
      setActiveTab(support?"support":"batches");
      const navigation=(support?openTicketView(item.id,item.batch_code || "Support conversation"):loadBatches()).catch(error=>{if(error.status===401)logout();});
      try {
        if (!item.is_read) {
          await request(`/api/v1/admin/activity/${encodeURIComponent(item.id)}/read`, { method: "PATCH" });
          state.activityItems = state.activityItems.map((entry) =>
            entry.id === item.id ? { ...entry, is_read: true } : entry
          );
          renderAdminNotifications();
        }
        await navigation;
      } catch (error) {
        if (error.status === 401) logout();
      }
    });
    list.appendChild(button);
  });
}

async function loadOverview(options = {}) {
  return window.AtlAdminWorkspace?.overview(options);
}

async function loadTabData(tab, { force = true } = {}) {
  if (tab === "overview") return loadOverview();
  if (tab === "products") return loadProducts({ reset: force || !state.products.length });
  if (tab === "orders") return loadNamedList("orders", { reset: force || !state.orders.length });
  if (tab === "transactions") return loadNamedList("transactions", { reset: force || !state.transactions.length });
  if (tab === "batches") return loadNamedList("batches", { reset: force || !state.batches.length });
  if (tab === "admins") {
    return Promise.all([
      loadNamedList("admins", { reset: force || !state.admins.length }),
      loadNamedList("users", { reset: force || !state.users.length })
    ]);
  }
  if (tab === "support") return loadTickets();
  if (tab === "analytics") return loadAnalytics();
  if (tab === "complaints") return loadComplaints();
}

async function loadProducts({ append = false, reset = false } = {}) {
  if (state.productPage.loading && append) return;
  if (!reset && !append && state.products.length) return;
  setText("catalogStatus", "");
  const page = state.productPage;
  if (reset) page.cursor = "";
  const seq = ++page.requestSeq;
  page.loading = true;
  if (!append && !state.products.length) setListLoading("products", true);
  try {
    const params = new URLSearchParams({ limit: "25" });
    if (state.productSearch) params.set("search", state.productSearch);
    if (append && page.cursor) params.set("cursor", page.cursor);
    const data = await request(`/api/v1/admin/products?${params}`);
    if (seq !== page.requestSeq) return;
    state.products = append ? [...state.products, ...(data.products || [])] : (data.products || []);
    page.cursor = data.page?.next_cursor || "";
    if (!append) page.total = Number(data.page?.total || state.products.length);
    page.hasMore = Boolean(data.page?.has_more);
    renderProductsTable();
    if (!state.productSearch) {
      writeAdminCache("products", { rows: state.products, page: { ...page, loading: false } });
    }
  } catch (error) {
    renderListFailure("products", error);
    throw error;
  } finally {
    if (seq === page.requestSeq) page.loading = false;
  }
}

const listEndpoints = {
  admins: ["/api/v1/admin/admins", "admins"],
  users: ["/api/v1/admin/users", "users"],
  orders: ["/api/v1/admin/orders", "orders"],
  batches: ["/api/v1/admin/batches", "batches"],
  transactions: ["/api/v1/admin/transactions", "transactions"]
};

async function loadNamedList(name, { append = false, reset = false } = {}) {
  const view = state.listViews[name];
  if (!view || (view.loading && append)) return;
  if (!reset && !append && state[name].length) return;
  if (reset) view.cursor = "";
  const seq = ++view.requestSeq;
  view.loading = true;
  if (!append && !state[name].length) setListLoading(name, true);
  try {
    const [endpoint, key] = listEndpoints[name];
    const params = new URLSearchParams({ limit: "25" });
    if (view.query) params.set("search", view.query);
    if (append && view.cursor) params.set("cursor", view.cursor);
    const data = await request(`${endpoint}?${params}`);
    if (seq !== view.requestSeq) return;
    state[name] = append ? [...state[name], ...(data[key] || [])] : (data[key] || []);
    view.cursor = data.page?.next_cursor || "";
    if (!append) view.total = Number(data.page?.total || state[name].length);
    view.hasMore = Boolean(data.page?.has_more);
    renderNamedList(name);
    if (!view.query) {
      writeAdminCache(name, { rows: state[name], page: { ...view, loading: false } });
    }
  } catch (error) {
    renderListFailure(name, error);
    throw error;
  } finally {
    if (seq === view.requestSeq) view.loading = false;
  }
}

async function loadAdminDirectory() {
  return Promise.all([
    loadNamedList("admins", { reset: true }),
    loadNamedList("users", { reset: true })
  ]);
}

async function loadBatches() {
  return loadNamedList("batches", { reset: true });
}

function renderBatchesTable() {
  const table = $("batchesTable");
  if (!table) return;
  table.innerHTML = "";
  const thead = document.createElement("thead");
  thead.innerHTML = `
    <tr>
      <th>Batch</th>
      <th>Date</th>
      <th>Status</th>
      <th>Transport</th>
      <th>Location</th>
      <th>Orders</th>
      <th>Collected</th>
      <th>Product Checklist</th>
      <th>Actions</th>
    </tr>
  `;
  const tbody = document.createElement("tbody");
  const batches = state.batches;
  if (!batches.length) {
    tbody.innerHTML = `<tr><td colspan="9">No batches yet.</td></tr>`;
    table.append(thead, tbody);
    renderBatchCards([]);
    updateListControls("batches", state.batches);
    return;
  }
  for (const batch of batches) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(batch.batch_code)}</td>
      <td>${format(batch.batch_date)}</td>
      <td>${escapeHtml(prettyBatchStatus(batch.status))}</td>
      <td>${escapeHtml(prettyTransportMode(batch.transport_mode))}</td>
      <td>${escapeHtml(batch.current_location || "-")}</td>
      <td>${format(batch.order_count)}</td>
      <td>${format(batch.total_ngn_collected)}</td>
      <td>${escapeHtml(batchChecklistSummary(batch))}</td>
      <td class="table-actions">
        ${isSuperAdmin() ? `<button type="button" class="secondary-button" data-action="edit-batch" data-id="${batch.id}">Details</button>` : ""}
        ${renderBatchActionButtons(batch)}
      </td>
    `;
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  table.querySelectorAll("[data-action='edit-batch']").forEach((button) => {
    button.addEventListener("click", () => openBatchDialog(button.dataset.id));
  });
  bindBatchWorkflowButtons(table);
  renderBatchCards(batches);
  updateListControls("batches", state.batches);
}

function renderAdminsTable() {
  const table = $("adminsTable");
  if (!table) return;
  table.innerHTML = "";
  const canManageAdmins = isSuperAdmin();
  const thead = document.createElement("thead");
  thead.innerHTML = `
    <tr>
      <th>Full Name</th>
      <th>Email</th>
      <th>Role</th>
      <th>Status</th>
      <th>Created</th>
      ${canManageAdmins ? "<th>Actions</th>" : ""}
    </tr>
  `;
  const tbody = document.createElement("tbody");
  const admins = state.admins;
  if (!admins.length) {
    tbody.innerHTML = `<tr><td colspan="${canManageAdmins ? 6 : 5}">No admins yet.</td></tr>`;
    table.append(thead, tbody);
    renderAdminCards([]);
    updateListControls("admins", state.admins);
    return;
  }
  for (const admin of admins) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(admin.full_name || "-")}</td>
      <td>${escapeHtml(admin.email || "-")}</td>
      <td>${escapeHtml(prettyRole(admin.role))}</td>
      <td>${admin.is_active ? "Active" : "Inactive"}</td>
      <td>${format(admin.created_at)}</td>
      ${canManageAdmins ? `<td class="table-actions">
        <button type="button" class="secondary-button" data-action="reset-admin-password" data-id="${admin.id}">Reset password</button>
        <button type="button" class="danger-button" data-action="delete-admin" data-id="${admin.id}">Delete admin</button>
      </td>` : ""}
    `;
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  if (canManageAdmins) {
    table.querySelectorAll("[data-action='reset-admin-password']").forEach((button) => {
      button.addEventListener("click", () => openResetAdminDialog(button.dataset.id));
    });
    table.querySelectorAll("[data-action='delete-admin']").forEach((button) => {
      button.addEventListener("click", () => deleteAdmin(button.dataset.id));
    });
  }
  renderAdminCards(admins);
  updateListControls("admins", state.admins);
}

function renderUsersTable() {
  const table = $("usersTable");
  if (!table) return;
  table.innerHTML = "";
  const canDeleteUsers = isSuperAdmin();
  const thead = document.createElement("thead");
  thead.innerHTML = `
    <tr>
      <th>Full Name</th>
      <th>Email</th>
      <th>Phone</th>
      <th>Country</th>
      <th>Status</th>
      <th>Created</th>
      ${canDeleteUsers ? "<th>Actions</th>" : ""}
    </tr>
  `;
  const tbody = document.createElement("tbody");
  const users = state.users;
  if (!users.length) {
    tbody.innerHTML = `<tr><td colspan="${canDeleteUsers ? 7 : 6}">No buyers yet.</td></tr>`;
    table.append(thead, tbody);
    renderUserCards([]);
    updateListControls("users", state.users);
    return;
  }
  for (const user of users) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(user.full_name || "-")}</td>
      <td>${escapeHtml(user.email || "-")}</td>
      <td>${escapeHtml(user.phone || "-")}</td>
      <td>${escapeHtml(user.country_code || "-")}</td>
      <td>${user.is_active ? "Active" : "Inactive"}</td>
      <td>${format(user.created_at)}</td>
      ${canDeleteUsers ? `<td class="table-actions"><button type="button" class="danger-button" data-action="delete-user" data-id="${user.id}">Delete user</button></td>` : ""}
    `;
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  if (canDeleteUsers) {
    table.querySelectorAll("[data-action='delete-user']").forEach((button) => {
      button.addEventListener("click", () => deleteUser(button.dataset.id));
    });
  }
  renderUserCards(users);
  updateListControls("users", state.users);
}

function renderAdminCards(rows) {
  const container = $("adminsCards");
  if (!container) return;
  const canManageAdmins = isSuperAdmin();
  if (!rows.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No admins yet.</p></article>`;
    return;
  }
  container.innerHTML = rows
    .map((admin) => `
      <article class="mobile-card">
        <h3 class="mobile-card-title">${escapeHtml(admin.full_name || "-")}</h3>
        <p class="mobile-card-meta">${escapeHtml(admin.email || "-")} · ${escapeHtml(prettyRole(admin.role))}</p>
        <p class="mobile-card-meta">${admin.is_active ? "Active" : "Inactive"} · ${format(admin.created_at)}</p>
        ${canManageAdmins ? `<div class="mobile-card-actions">
          <button type="button" class="secondary-button" data-action="reset-admin-password" data-id="${admin.id}">Reset password</button>
          <button type="button" class="danger-button" data-action="delete-admin" data-id="${admin.id}">Delete admin</button>
        </div>` : ""}
      </article>
    `)
    .join("");
  if (canManageAdmins) {
    container.querySelectorAll("[data-action='reset-admin-password']").forEach((button) => {
      button.addEventListener("click", () => openResetAdminDialog(button.dataset.id));
    });
    container.querySelectorAll("[data-action='delete-admin']").forEach((button) => {
      button.addEventListener("click", () => deleteAdmin(button.dataset.id));
    });
  }
}

function renderUserCards(rows) {
  const container = $("usersCards");
  if (!container) return;
  const canDeleteUsers = isSuperAdmin();
  if (!rows.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No buyers yet.</p></article>`;
    return;
  }
  container.innerHTML = rows
    .map((user) => `
      <article class="mobile-card">
        <h3 class="mobile-card-title">${escapeHtml(user.full_name || "-")}</h3>
        <p class="mobile-card-meta">${escapeHtml(user.email || "-")} · ${escapeHtml(user.phone || "-")}</p>
        <p class="mobile-card-meta">${escapeHtml(user.country_code || "-")} · ${user.is_active ? "Active" : "Inactive"}</p>
        <p class="mobile-card-meta">${format(user.created_at)}</p>
        ${canDeleteUsers ? `<div class="mobile-card-actions"><button type="button" class="danger-button" data-action="delete-user" data-id="${user.id}">Delete user</button></div>` : ""}
      </article>
    `)
    .join("");
  if (canDeleteUsers) {
    container.querySelectorAll("[data-action='delete-user']").forEach((button) => {
      button.addEventListener("click", () => deleteUser(button.dataset.id));
    });
  }
}

function renderBatchCards(rows) {
  const container = $("batchesCards");
  if (!container) return;
  if (!rows.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No batches yet.</p></article>`;
    return;
  }
  container.innerHTML = rows
    .map((batch) => {
      return `
      <article class="mobile-card">
        <h3 class="mobile-card-title">${escapeHtml(batch.batch_code)}</h3>
        <p class="mobile-card-meta">${escapeHtml(format(batch.batch_date))} · ${escapeHtml(prettyBatchStatus(batch.status))}</p>
        <p class="mobile-card-meta">${escapeHtml(prettyTransportMode(batch.transport_mode))} · ${escapeHtml(batch.current_location || "-")}</p>
        <p class="mobile-card-meta">${format(batch.order_count)} orders · NGN ${format(batch.total_ngn_collected)}</p>
        <p class="mobile-card-meta">Checklist: ${escapeHtml(batchChecklistSummary(batch))}</p>
        <div class="mobile-card-actions">
           ${isSuperAdmin() ? `<button type="button" class="secondary-button" data-action="edit-batch" data-id="${batch.id}">Details</button>` : ""}
           ${renderBatchActionButtons(batch)}
         </div>
       </article>
    `;
    })
    .join("");
  container.querySelectorAll("[data-action='edit-batch']").forEach((button) => {
    button.addEventListener("click", () => openBatchDialog(button.dataset.id));
  });
  bindBatchWorkflowButtons(container);
}

function renderProductsTable() {
  const table = $("productsTable");
  table.innerHTML = "";
  const visibleProducts = state.products;
  updateCatalogControls();
  const thead = document.createElement("thead");
  thead.innerHTML = `
    <tr>
      <th>Image</th>
      <th>SKU</th>
      <th>Title</th>
      <th>Category</th>
      <th>Regular Price</th>
      <th>Crossed-out Original</th>
      <th>Flash Price</th>
      <th>Stock</th>
      <th>Status</th>
      <th>Actions</th>
    </tr>
  `;
  const tbody = document.createElement("tbody");
  if (!visibleProducts.length) {
    tbody.innerHTML = `<tr><td colspan="10">${state.products.length ? "No products match this search." : "No products uploaded yet."}</td></tr>`;
    table.append(thead, tbody);
    renderProductCards(visibleProducts);
    return;
  }
  for (const product of visibleProducts) {
    const row = document.createElement("tr");
    const imageUrl = displayImageUrl(product.image_urls?.[0] || "");
    const category = product.category_path?.[0] || "-";
    const statusClass = product.is_active ? "active" : "inactive";
    const statusLabel = product.is_active ? "Live" : "Hidden";
    row.innerHTML = `
      <td>${imageUrl ? `<img class="product-thumb" src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : "-"}</td>
      <td>${escapeHtml(product.sku)}</td>
      <td>${escapeHtml(product.title)}</td>
      <td>${escapeHtml(category)}</td>
      <td>${format(product.local_selling_price)}</td>
      <td>${product.compare_at_price ? format(product.compare_at_price) : "-"}</td>
      <td>${product.is_flash_sale ? format(product.flash_sale_price) : "-"}</td>
      <td>${format(product.inventory_count)}</td>
      <td><span class="status-pill ${statusClass}">${statusLabel}</span></td>
      <td class="table-actions">
        <button type="button" class="secondary-button" data-action="edit" data-id="${product.id}">Edit</button>
        <button type="button" class="danger-button" data-action="delete" data-id="${product.id}">Delete</button>
      </td>
    `;
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  table.querySelectorAll("[data-action='edit']").forEach((button) => {
    button.addEventListener("click", () => openEditDialog(button.dataset.id));
  });
  table.querySelectorAll("[data-action='delete']").forEach((button) => {
    button.addEventListener("click", () => deleteProduct(button.dataset.id));
  });
  renderProductCards(visibleProducts);
}

function renderProductCards(products) {
  const container = $("productsCards");
  if (!container) return;
  const rows = products || state.products;
  if (!rows.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">${state.products.length ? "No products match this search." : "No products uploaded yet."}</p></article>`;
    return;
  }
  container.innerHTML = rows
    .map((product) => {
      const imageUrl = displayImageUrl(product.image_urls?.[0] || "");
      const category = product.category_path?.[0] || "-";
      const statusClass = product.is_active ? "active" : "inactive";
      const statusLabel = product.is_active ? "Live" : "Hidden";
      return `
        <article class="mobile-card">
          <div class="mobile-card-head">
            ${imageUrl ? `<img class="product-thumb" src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : ""}
            <div>
              <h3 class="mobile-card-title">${escapeHtml(product.title)}</h3>
              <p class="mobile-card-meta">${escapeHtml(product.sku)} · ${escapeHtml(category)}</p>
              <p class="mobile-card-meta">Regular ${format(product.local_selling_price)}${product.compare_at_price ? ` · original ${format(product.compare_at_price)}` : ""}${product.is_flash_sale ? ` · flash ${format(product.flash_sale_price)}` : ""}</p>
              <p class="mobile-card-meta">Stock ${format(product.inventory_count)} · <span class="status-pill ${statusClass}">${statusLabel}</span></p>
            </div>
          </div>
          <div class="mobile-card-actions">
            <button type="button" class="secondary-button" data-action="edit" data-id="${product.id}">Edit</button>
            <button type="button" class="danger-button" data-action="delete" data-id="${product.id}">Delete</button>
          </div>
        </article>
      `;
    })
    .join("");
  container.querySelectorAll("[data-action='edit']").forEach((button) => {
    button.addEventListener("click", () => openEditDialog(button.dataset.id));
  });
  container.querySelectorAll("[data-action='delete']").forEach((button) => {
    button.addEventListener("click", () => deleteProduct(button.dataset.id));
  });
}

function updateCatalogControls() {
  const totalCount = state.productPage.total;
  const visibleCount = state.products.length;
  setText(
    "catalogSummary",
    totalCount
      ? `Showing ${visibleCount} of ${totalCount} matching products.`
      : "No products uploaded yet."
  );
  $("showMoreProductsButton").classList.toggle("hidden", !state.productPage.hasMore);
  $("collapseProductsButton").classList.toggle("hidden", visibleCount <= 25);
}

function renderOrderCards(rows) {
  const container = $("ordersCards");
  if (!container) return;
  if (!rows.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No orders yet.</p></article>`;
    return;
  }
  container.innerHTML = rows
    .map(
      (row) => `
      <article class="mobile-card">
        <h3 class="mobile-card-title">${escapeHtml(row.email)}</h3>
        <p class="mobile-card-meta">${escapeHtml(row.status)} · ${escapeHtml(row.stage)}</p>
        <p class="mobile-card-meta">Total ${format(row.total_amount)} · Service fee ${format(row.platform_fee)}</p>
        <p class="mobile-card-meta">${format(row.created_at)}</p>
      </article>
    `
    )
    .join("");
}

function renderTransactionCards(rows) {
  const container = $("transactionsCards");
  if (!container) return;
  if (!rows.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No transactions yet.</p></article>`;
    return;
  }
  container.innerHTML = rows
    .map(
      (row) => `
      <article class="mobile-card">
        <h3 class="mobile-card-title">${escapeHtml(row.email)}</h3>
        <p class="mobile-card-meta">${escapeHtml(row.provider || "-")} · ${escapeHtml((row.purpose || "payment").replaceAll("_", " "))}</p>
        <p class="mobile-card-meta">Payment ${escapeHtml(row.payment_status)} · refund ${escapeHtml(row.refund_status)}</p>
        <p class="mobile-card-meta">Order ID: ${escapeHtml(row.order_id || "-")}</p>
        <p class="mobile-card-meta">Chargeback ${escapeHtml(row.chargeback_status)} · settlement ${escapeHtml(row.settlement_status)}</p>
        <p class="mobile-card-meta">${escapeHtml(row.currency)} ${format(row.total_amount)}</p>
        <p class="mobile-card-meta">${escapeHtml(row.provider_reference || row.flutterwave_tx_ref || "-")}</p>
      </article>
    `
    )
    .join("");
}

function openEditDialog(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) {
    return;
  }
  const form = $("editProductForm");
  form.elements.id.value = product.id;
  form.elements.title.value = product.title || "";
  form.elements.description.value = product.description || "";
  form.elements.local_selling_price.value = product.local_selling_price || 0;
  form.elements.compare_at_price.value = product.compare_at_price || "";
  form.elements.inventory_count.value = product.inventory_count || 0;
  form.elements.is_active.checked = Boolean(product.is_active);
	form.elements.is_flash_sale.checked = Boolean(product.is_flash_sale);
	form.elements.flash_sale_price.value = product.flash_sale_price || "";
  form.elements.image_files.value = "";
  form.elements.image_urls.value = (product.image_urls || []).join("\n");
  renderEditImagePreview(product.image_urls || []);
  setText("editProductMeta", `SKU ${product.sku}`);
  setText("editProductStatus", "");
  $("editProductDialog").showModal();
}

function closeEditDialog() {
  $("editProductDialog").close();
}

function openBatchDialog(batchId) {
  const batch = state.batches.find((item) => item.id === batchId);
  if (!batch) return;
  const form = $("editBatchForm");
  form.elements.id.value = batch.id;
  form.elements.transport_mode.value = batch.transport_mode || "air";
  form.elements.current_location.value = batch.current_location || "";
  form.elements.notes.value = batch.notes || "";
  setText("editBatchMeta", `${batch.batch_code} · ${format(batch.batch_date)} · ${batch.order_count} orders`);
  setText("editBatchStatus", "");
  $("editBatchDialog").showModal();
}

function closeBatchDialog() {
  $("editBatchDialog").close();
}

function openResetAdminDialog(adminId) {
  const admin = state.admins.find((item) => item.id === adminId);
  if (!admin) return;
  state.resetAdminTarget = admin;
  const form = $("resetAdminForm");
  form.elements.id.value = admin.id;
  form.elements.password.value = "";
  form.elements.password.type = "password";
  const toggle = $("toggleResetAdminPassword");
  if (toggle) toggle.textContent = "Show";
  setText("resetAdminMeta", `${admin.full_name || "-"} · ${admin.email || "-"}`);
  setText("resetAdminStatus", "");
  $("resetAdminDialog").showModal();
}

function closeResetAdminDialog() {
  state.resetAdminTarget = null;
  $("resetAdminDialog").close();
}

async function saveProductEdits(event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const submitButton = formElement.querySelector('button[type="submit"]');
  const form = new FormData(formElement);
  const productId = String(form.get("id") || "");
  setText("editProductStatus", "");
  if (submitButton) submitButton.disabled = true;
  try {
    const pricing = validateProductPricing(form);
    const currentImageUrls = parseImageUrls(String(form.get("image_urls") || ""));
    const uploadedUrls = await uploadProductImages(
      form.getAll("image_files").filter((file) => file instanceof File && file.size > 0),
      "editProductStatus"
    );
    await request(`/api/v1/admin/products/${productId}`, {
      method: "PATCH",
      body: {
        title: String(form.get("title") || "").trim(),
        description: String(form.get("description") || ""),
        local_selling_price: pricing.regularPrice,
        compare_at_price: pricing.originalPrice,
        inventory_count: Number(form.get("inventory_count") || 0),
        is_active: form.get("is_active") === "on",
		is_flash_sale: pricing.isFlashSale,
		flash_sale_price: pricing.flashPrice,
        image_urls: [...uploadedUrls, ...currentImageUrls]
      }
    });
    closeEditDialog();
    await loadProducts({ reset: true });
    setText("catalogStatus", "Product updated.");
    $("catalogStatus").className = "success";
  } catch (error) {
    $("editProductStatus").className = "error";
    setText("editProductStatus", error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function saveBatchEdits(event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const submitButton = formElement.querySelector('button[type="submit"]');
  const form = new FormData(formElement);
  const batchId = String(form.get("id") || "");
  setText("editBatchStatus", "");
  if (submitButton) submitButton.disabled = true;
  try {
    await request(`/api/v1/admin/batches/${batchId}`, {
      method: "PATCH",
      body: {
        transport_mode: String(form.get("transport_mode") || ""),
        current_location: String(form.get("current_location") || ""),
        notes: String(form.get("notes") || "")
      }
    });
    closeBatchDialog();
    await loadBatches();
    $("catalogStatus").className = "success";
    setText("catalogStatus", "Batch updated.");
  } catch (error) {
    $("editBatchStatus").className = "error";
    setText("editBatchStatus", error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function saveResetAdminPassword(event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const submitButton = formElement.querySelector('button[type="submit"]');
  const form = new FormData(formElement);
  const adminId = String(form.get("id") || "");
  setText("resetAdminStatus", "");
  if (submitButton) submitButton.disabled = true;
  try {
    await request(`/api/v1/admin/admins/${adminId}/password`, {
      method: "PATCH",
      body: {
        password: String(form.get("password") || "")
      }
    });
    closeResetAdminDialog();
    $("catalogStatus").className = "success";
    setText("catalogStatus", "Admin password reset.");
  } catch (error) {
    $("resetAdminStatus").className = "error";
    setText("resetAdminStatus", error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

async function deleteProduct(productId) {
  const product = state.products.find((item) => item.id === productId);
  if (!product) {
    return;
  }
  const confirmed = window.confirm(
    `Permanently delete "${product.title}" from the database and remove its images from storage? This cannot be undone.`
  );
  if (!confirmed) {
    return;
  }
  setText("catalogStatus", "");
  try {
    await request(`/api/v1/admin/products/${productId}`, { method: "DELETE" });
    await loadProducts({ reset: true });
    $("catalogStatus").className = "success";
    setText("catalogStatus", `Deleted ${product.sku} from catalog and storage.`);
  } catch (error) {
    $("catalogStatus").className = "error";
    setText("catalogStatus", error.message);
  }
}

async function deleteUser(userId) {
  const user = state.users.find((item) => item.id === userId);
  if (!user) {
    return;
  }
  const confirmed = window.confirm(
    `Delete buyer "${user.full_name}" and all associated orders, reviews, and history? This cannot be undone.`
  );
  if (!confirmed) {
    return;
  }
  setText("catalogStatus", "");
  try {
    await request(`/api/v1/admin/users/${userId}`, { method: "DELETE" });
    await loadAdminDirectory();
    $("catalogStatus").className = "success";
    setText("catalogStatus", `Deleted ${user.full_name}.`);
  } catch (error) {
    $("catalogStatus").className = "error";
    setText("catalogStatus", error.message);
  }
}

async function deleteAdmin(adminId) {
  const admin = state.admins.find((item) => item.id === adminId);
  if (!admin) {
    return;
  }
  const confirmed = window.confirm(
    `Delete admin "${admin.full_name}" (${admin.email})?

This removes their sign-in and every permission straight away, and frees the email. It cannot be undone; to bring them back you create a new admin.

Their name stays on past work (documents they reviewed, listings they approved) so history is kept.

To pause someone instead, use Manage access and untick "Account enabled".`
  );
  if (!confirmed) {
    return;
  }
  setText("adminStatus", "");
  try {
    await request(`/api/v1/admin/admins/${adminId}`, { method: "DELETE" });
    await loadAdminDirectory();
    $("adminStatus").className = "success";
    setText("adminStatus", `Deleted ${admin.full_name}. They can no longer sign in; their name stays on past work.`);
  } catch (error) {
    $("adminStatus").className = "error";
    setText("adminStatus", error.message);
  }
}

function isSuperAdmin() {
  return state.role === "super_admin";
}

function isCatalogAdmin() {
  return state.role === "catalog_admin";
}

function isProcurementAdmin() {
  return state.role === "procurement_admin";
}

function isCourierAdmin() {
  return state.role === "courier_admin";
}

function roleLabel(value) {
  switch (String(value || "").toLowerCase()) {
    case "super_admin":
      return "Super Admin";
    case "catalog_admin": return "Marketplace Admin";
    case "support_admin": return "Support";
    case "moderation_admin": return "Moderation lead";
    case "verification_admin": return "Provider verification";
    case "listings_admin": return "Listings review";
    case "safety_admin": return "Safety and complaints";
    case "finance_admin": return "Finance";
    case "ads_admin": return "Advertising";
    default:
      return String(value || "")
        .replaceAll("_", " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }
}

function sessionRoleLabel(value) {
  const role = String(value || "").trim().toLowerCase();
  if (!role) return "";
  return `${roleLabel(role)} · ${role}`;
}

function allowedTabsForRole(role = state.role) { return window.AtlAdminRoles.tabs(role); }

function configureRoleUi() {
  const allowedTabs = new Set(allowedTabsForRole());
  $("adminNotificationButton")?.classList.toggle("hidden",!["super_admin","catalog_admin","support_admin"].includes(state.role));
  document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((button) => {
    button.classList.toggle("hidden", !allowedTabs.has(button.dataset.tab));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("hidden", !allowedTabs.has(panel.dataset.panel));
  });
  $("purchaseManifestPanel")?.classList.toggle("hidden", !manifestView.batchId);
  $("confirmDeliveredPanel")?.classList.toggle("hidden", !(isCourierAdmin() && deliveryView.batchId));
  $("paymentReconciliationForm")?.classList.toggle("hidden", !isSuperAdmin());
  const sessionName = $("sessionName");
  const sessionRole = $("sessionRole");
  if (sessionName) sessionName.textContent = state.fullName || "Signed in";
  if (sessionRole) sessionRole.textContent = sessionRoleLabel(state.role);
  setActiveTab(state.activeTab, { persist: false });
}

async function reconcileFlutterwavePayment(event) {
  event.preventDefault();
  if (!isSuperAdmin()) return;
  const form = event.currentTarget;
  const button = $("reconcilePaymentButton");
  if (button.disabled) return;
  const status = $("paymentReconciliationStatus");
  const values = new FormData(form);
  const orderId = String(values.get("order_id") || "").trim();
  const txRef = String(values.get("tx_ref") || "").trim();
  if (!orderId || !txRef) return;

  button.disabled = true;
  button.textContent = "Verifying…";
  status.className = "muted";
  status.textContent = "Checking the transaction directly with Flutterwave…";
  try {
    const result = await request("/api/v1/admin/payments/flutterwave/reconcile", {
      method: "POST",
      body: { order_id: orderId, tx_ref: txRef }
    });
    if (result.payment_state === "pending") {
      status.className = "error";
      status.textContent = `Flutterwave reports ${result.gateway_status || "pending"}; no order data was changed.`;
      return;
    }
    status.className = "success";
    status.textContent = `Payment confirmed. Order ${result.order_id} is now available in the buyer's Track page. Seller bank payout is handled separately by Flutterwave. No new charge was made.`;
    state.transactions = [];
    await Promise.allSettled([loadOverview(), loadNamedList("transactions", { reset: true })]);
  } catch (error) {
    status.className = "error";
    status.textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Verify and reconcile";
  }
}

function renderSession({ restoring = false } = {}) {
  const isAuthenticated = Boolean(state.token);
  $("authPanel").classList.toggle("hidden", isAuthenticated || restoring);
  $("dashboard").classList.toggle("hidden", !isAuthenticated || restoring);
  if (!restoring) document.documentElement.classList.remove("admin-session-restoring");
  if (isAuthenticated && !restoring) {
    configureRoleUi();
  }
}

async function restoreSession() {
  try {
    const session = await request("/api/v1/admin/session");
    state.role = session.role || "";
    state.adminId = session.admin_id || "";
    state.fullName = session.full_name || "";
    localStorage.setItem("across.admin.role", state.role);
    localStorage.setItem("across.admin.adminId", state.adminId);
    localStorage.setItem("across.admin.fullName", state.fullName);
    hydrateAdminCache();
    initializeAdminDrafts();
    await openDashboard();
    startAdminActivityPolling();
  } catch (error) {
    if (error.status === 401) {
      logout();
      setText("authError", "Your session expired. Sign in again.");
      return;
    }
    // Keep the token for a retry, but never reveal protected UI from stale
    // local role data when the server could not validate the session.
    document.documentElement.classList.remove("admin-session-restoring");
    $("authPanel").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
    setText("authError", `Unable to verify your session right now. ${error.message}`);
  }
}

function logout() {
  // Close Settings (where Sign out lives) and any other open window, so the sign-in page shows.
  document.querySelectorAll("dialog[open]").forEach((dialog) => dialog.close());
  $("adminNotificationPanel")?.classList.add("hidden");
  stopAdminActivityPolling();
  ticketListSequence++; ticketRequestSequence++; ticketListBusy = false;
  ticketCache.clear();state.supportTickets = []; ticketHistory = []; ticketCursor = ""; ticketListCursor = ""; currentTicketId = null;
  $("ticketMessages").classList.add("hidden"); $("ticketMessagesList").textContent = "";
  $("ticketsTable").innerHTML = ""; $("ticketsCards").innerHTML = "";
  $("earlierTicketsButton").classList.add("hidden"); setText("ticketListStatus", "");
  state.token = "";
  state.adminId = "";
  state.role = "";
  state.fullName = "";
  for (const key of ["token", "adminId", "role", "fullName", "activeTab"]) {
    localStorage.removeItem(`across.admin.${key}`);
  }
  clearAdminCache();
  clearAdminDrafts();
  loadedPanels.clear();
  renderSession();
}

window.MessageReceiptSession=window.AtlMessageReceipts?.create({request:(path,options={})=>request('/api/v1/admin'+path,{...options,body:options.body?JSON.parse(options.body):undefined}),getActor:()=>state.token,admin:true});

async function request(path, options = {}) {
  const authToken = state.token;
  const readOnly = !options.method || options.method === "GET";
  for (let attempt = 0; attempt < (readOnly && options.retry !== false ? 2 : 1); attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
    try {
      const response = await fetch(`${state.apiUrl}${path}`, {
        signal: controller.signal, method: options.method || "GET", cache: "no-store",
        headers: { "Content-Type": "application/json", ...(options.auth === false ? {} : { Authorization: `Bearer ${authToken}` }) },
        body: options.body ? JSON.stringify(options.body) : undefined
      });
      const raw = await response.text();
      if (options.auth !== false && authToken !== state.token) throw new Error("Session changed; previous response ignored.");
      let data = {};
      if (raw) { try { data = JSON.parse(raw); } catch { data = {message: raw.trim().startsWith("<") ? "The service is temporarily unavailable." : raw}; } }
      if (!response.ok) {
        const error = new Error(data.message || data.error || `Request failed: ${response.status}`);
        error.status = response.status;
        if (response.status === 401 && options.auth !== false && authToken === state.token) {
          logout();
          setText("authError", "Your admin session expired. Sign in again.");
        }
        throw error;
      }
      globalThis.MessageReceiptSession?.observe(path,data,authToken);
      return data;
    } catch (error) {
      const transient = error.name === "AbortError" || error instanceof TypeError || [502,503,504].includes(error.status);
      if (readOnly && options.retry !== false && attempt === 0 && transient && authToken === state.token) continue;
      if (error.name === "AbortError" || error instanceof TypeError) throw new Error(readOnly ? "Unable to connect. Previously loaded information is kept. Please retry." : "Could not confirm whether your change was saved. Refresh to check before trying again.");
      throw error;
    } finally { clearTimeout(timeout); }
  }
}

function updateListControls(name, rows) {
  const view = state.listViews[name];
  setText(`${name}Summary`, `Showing ${rows.length} of ${view.total} matching ${name}.`);
  const button = document.querySelector(`[data-list-toggle="${name}"]`);
  if (!button) return;
  if (!view.hasMore && rows.length <= 25) {
    button.textContent = "";
  } else if (!view.hasMore) {
    button.textContent = "Collapse";
  } else {
    button.textContent = "Load 25 more";
  }
}

function setListLoading(name, isLoading) {
  if (!isLoading) return;
  const table = $(`${name}Table`);
  if (table) {
    table.innerHTML = `<tbody>${Array.from({ length: 5 }, () =>
      `<tr><td colspan="8"><span class="skeleton-line"></span></td></tr>`
    ).join("")}</tbody>`;
  }
  const cards = $(`${name}Cards`);
  if (cards) {
    cards.innerHTML = `<article class="mobile-card"><span class="skeleton-line"></span></article>`;
  }
  setText(`${name}Summary`, "Loading…");
}

function renderNamedList(name) {
  if (name === "admins") return renderAdminsTable();
  if (name === "users") return renderUsersTable();
  if (name === "batches") return renderBatchesTable();
  if (name === "orders") {
    const rows = state.orders;
    renderTable("ordersTable", ["email", "status", "stage", "total_amount", "platform_fee", "created_at"], rows);
    renderOrderCards(rows);
    return updateListControls(name, state.orders);
  }
  if (name === "transactions") {
    const rows = state.transactions;
    renderTable("transactionsTable", ["order_id", "email", "provider", "purpose", "payment_status", "refund_status", "chargeback_status", "settlement_status", "total_amount", "currency", "provider_reference", "provider_transaction_id"], rows);
    renderTransactionCards(rows);
    attachTransactionRecoveryActions(rows);
    updateListControls(name, state.transactions);
  }
}

function canRecoverTransaction(row) {
  return isSuperAdmin() && row.provider === "flutterwave" && row.purpose === "order" && row.payment_status !== "succeeded" && Boolean(row.order_id && row.provider_reference);
}

function recoverTransaction(row) {
  if (!canRecoverTransaction(row) || $("reconcilePaymentButton")?.disabled) return;
  const form = $("paymentReconciliationForm");
  form.elements.order_id.value = row.order_id;
  form.elements.tx_ref.value = row.provider_reference;
  form.scrollIntoView?.({behavior: "smooth", block: "center"});
  void reconcileFlutterwavePayment({preventDefault() {}, currentTarget: form});
}

function attachTransactionRecoveryActions(rows) {
  if (!isSuperAdmin()) return;
  const table = $("transactionsTable");
  const header = table?.querySelector("thead tr");
  if (header) {const cell=document.createElement("th");cell.textContent="Recovery";header.insertBefore(cell,header.firstChild);}
  const tableRows = table?.querySelectorAll("tbody tr") || [];
  const cards = $("transactionsCards")?.querySelectorAll("article") || [];
  for (let index=0;index<rows.length;index++) {
    const row=rows[index];
    for (const [target,isTable] of [[tableRows[index],true],[cards[index],false]]) {
      if (!target) continue;
      const container=document.createElement(isTable?"td":"div");container.className="table-actions";
      if (canRecoverTransaction(row)) {
        const button=document.createElement("button");button.type="button";button.className="secondary-button";button.textContent="Check and recover";
        button.title="Verify this existing payment with Flutterwave. No new charge.";
        button.addEventListener("click",()=>recoverTransaction(row));container.append(button);
      } else {container.textContent=row.payment_status==="succeeded"?"Confirmed":"-";}
      if (isTable) target.insertBefore(container,target.firstChild);else target.append(container);
    }
  }
}

function showListError(name, error) {
  const statusId = name === "products" ? "catalogStatus" : name === "batches" ? "batchStatus" : null;
  if (statusId) {
    $(statusId).className = "error";
    setText(statusId, error.message);
  }
}

function adminCacheKey(name) {
  return `across.admin.cache.v1:${state.apiUrl}:${state.role}:${name}`;
}

function writeAdminCache(name, value) {
  try {
    sessionStorage.setItem(adminCacheKey(name), JSON.stringify({ savedAt: Date.now(), value }));
  } catch {
    // Cache failures must never block live data.
  }
}

function readAdminCache(name) {
  try {
    const cached = JSON.parse(sessionStorage.getItem(adminCacheKey(name)) || "null");
    if (!cached || Date.now() - cached.savedAt > CACHE_TTL_MS) return null;
    return cached.value;
  } catch {
    return null;
  }
}

function hydrateAdminCache() {
  const overview = readAdminCache("overview");
  if (overview) {
    setText("orderCount", overview.order_count ?? 0);
    setText("transactionCount", overview.transaction_count ?? 0);
    setText("manifestCount", overview.manifest_count ?? overview.batch_count ?? 0);
  }
  const products = readAdminCache("products");
  if (products?.rows) {
    state.products = products.rows;
    Object.assign(state.productPage, products.page, { loading: false, requestSeq: 0 });
    renderProductsTable();
  }
  for (const name of Object.keys(listEndpoints)) {
    const cached = readAdminCache(name);
    if (!cached?.rows) continue;
    state[name] = cached.rows;
    Object.assign(state.listViews[name], cached.page, { loading: false, requestSeq: 0 });
    renderNamedList(name);
  }
}

function clearAdminCache() {
  for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
    const key = sessionStorage.key(index);
    if (key?.startsWith("across.admin.cache.v1:")) sessionStorage.removeItem(key);
  }
}

function renderListFailure(name, error) {
  const rows = name === "products" ? state.products : state[name];
  const summaryId = name === "products" ? "catalogSummary" : `${name}Summary`;
  if (rows?.length) {
    setText(summaryId, `Showing cached data. Refresh failed: ${error.message}`);
    return;
  }
  const table = $(`${name}Table`);
  if (table) {
    table.innerHTML = `<tbody><tr><td colspan="9">Unable to load data: ${escapeHtml(error.message)}</td></tr></tbody>`;
  }
  const cards = $(`${name}Cards`);
  if (cards) {
    cards.innerHTML = `<article class="mobile-card"><p class="error">Unable to load data: ${escapeHtml(error.message)}</p></article>`;
  }
  setText(summaryId, "Data unavailable.");
}

const ADMIN_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const ADMIN_DRAFT_FORM_IDS = ["productForm", "adminForm", "complaintForm"];

function adminDraftKey(formId) {
  return `across.admin.draft.v1:${state.apiUrl}:${state.adminId}:${formId}`;
}

function isDraftSafeField(field) {
  const type = String(field.type || "").toLowerCase();
  const identity = String(field.name || field.id || "").toLowerCase();
  return !field.disabled
    && !["password", "file", "hidden", "submit", "button"].includes(type)
    && !/(password|secret|token|card|cvv|pin)/.test(identity);
}

function serializeFormDraft(form) {
  const values = {};
  for (const field of Array.from(form.elements)) {
    if (!isDraftSafeField(field)) continue;
    const key = field.name || field.id;
    if (!key) continue;
    values[key] = field.type === "checkbox" ? field.checked : field.value;
  }
  return values;
}

function restoreFormDraft(form) {
  try {
    const saved = JSON.parse(localStorage.getItem(adminDraftKey(form.id)) || "null");
    if (!saved || Date.now() - saved.savedAt > ADMIN_DRAFT_TTL_MS) {
      localStorage.removeItem(adminDraftKey(form.id));
      return;
    }
    let restored = 0;
    for (const field of Array.from(form.elements)) {
      if (!isDraftSafeField(field)) continue;
      const key = field.name || field.id;
      if (!key || !(key in saved.values)) continue;
      if (field.type === "checkbox") field.checked = Boolean(saved.values[key]);
      else field.value = String(saved.values[key] ?? "");
      restored += 1;
    }
    if (restored) setDraftHint(form, `Draft restored from ${new Date(saved.savedAt).toLocaleString()}.`);
  } catch {
    localStorage.removeItem(adminDraftKey(form.id));
  }
}

function saveFormDraft(form) {
  const values = serializeFormDraft(form);
  const hasContent = Object.values(values).some((value) => value !== "" && value !== false);
  if (!hasContent) {
    clearFormDraft(form);
    return;
  }
  try {
    localStorage.setItem(adminDraftKey(form.id), JSON.stringify({ savedAt: Date.now(), values }));
    setDraftHint(form, "Draft saved on this device.");
  } catch {
    setDraftHint(form, "Draft could not be saved on this device.");
  }
}

function clearFormDraft(form) {
  if (!form?.id || !state.adminId) return;
  localStorage.removeItem(adminDraftKey(form.id));
  form.querySelector("[data-draft-hint]")?.remove();
}

function setDraftHint(form, message) {
  let hint = form.querySelector("[data-draft-hint]");
  if (!hint) {
    hint = document.createElement("p");
    hint.dataset.draftHint = "true";
    hint.className = "muted draft-hint";
    form.appendChild(hint);
  }
  hint.textContent = message;
}

function initializeAdminDrafts() {
  if (!state.adminId) return;
  for (const formId of ADMIN_DRAFT_FORM_IDS) {
    const form = $(formId);
    if (!form || form.dataset.draftBound === "true") continue;
    form.dataset.draftBound = "true";
    restoreFormDraft(form);
    const persist = debounce(() => saveFormDraft(form), 350);
    form.addEventListener("input", persist);
    form.addEventListener("change", persist);
  }
}

function clearAdminDrafts() {
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith("across.admin.draft.v1:")) localStorage.removeItem(key);
  }
}

function debounce(fn, waitMs) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), waitMs);
  };
}

async function uploadProductImages(files, statusId = "productStatus") {
  const urls = [];
  for (const sourceFile of files) {
    const file = await normalizeProductImage(sourceFile, statusId);
    const mimeType = String(file.type || "").toLowerCase();
    if (!["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      throw new Error(`${file.name} is not supported. Use JPG, PNG, or WebP so product images display on every supported phone.`);
    }
    setText(statusId, `Uploading ${file.name}...`);
    const presign = await request("/api/v1/admin/uploads/presign", {
      method: "POST",
      body: {
        filename: file.name,
        mimeType,
        kind: "image",
        scope: "products"
      }
    });
    await putFile(presign.uploadUrl, file, mimeType);
    urls.push(presign.viewUrl || presign.publicUrl);
  }
  return urls.filter(Boolean);
}

async function normalizeProductImage(file, statusId) {
  const mimeType = String(file.type || "").toLowerCase();
  const isAvif = mimeType === "image/avif" || /\.avif$/i.test(file.name || "");
  if (!isAvif) return file;

  setText(statusId, `Converting ${file.name} for phone compatibility...`);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
    const maxSide = 2400;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("image converter unavailable");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.88));
    if (!blob) throw new Error("image conversion failed");
    const portableName = String(file.name || "product.avif").replace(/\.avif$/i, "") + ".webp";
    return new File([blob], portableName, { type: "image/webp", lastModified: Date.now() });
  } catch {
    throw new Error(`${file.name} could not be converted. Please save it as JPG, PNG, or WebP and upload it again.`);
  } finally {
    if (bitmap && typeof bitmap.close === "function") bitmap.close();
  }
}

async function putFile(uploadUrl, file, mimeType) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 180000);
  try {
    const response = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": mimeType },
      body: file,
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Upload failed: ${response.status}. Check S3 CORS and bucket credentials.`);
    }
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("Upload timed out. The file may be too large or the network is slow. If this repeats with a small image, check S3 CORS and backend AWS credentials.");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function setActiveTab(tab, options = {}) {
  const allowedTabs = allowedTabsForRole();
  const knownTabs = new Set(allowedTabs);
  const nextTab = knownTabs.has(tab) ? tab : allowedTabs[0] || "overview";
  state.activeTab = nextTab;
  if (options.persist !== false) {
    localStorage.setItem("across.admin.activeTab", nextTab);
  }
  document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === nextTab);
  });
  const activeDesktopNavItem = document.querySelector(`.nav-item[data-tab="${nextTab}"]`);
  if (activeDesktopNavItem) {
    requestAnimationFrame(() => activeDesktopNavItem.scrollIntoView({ block: "nearest" }));
  }
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.panel !== nextTab || !knownTabs.has(panel.dataset.panel));
  });
}

const manifestView = { batchId: "", items: [], cursor: "", total: 0, hasMore: false, query: "", loading: false };
const deliveryView = { batchId: "", orders: [], cursor: "", total: 0, hasMore: false, query: "", loading: false };
const selectedDeliveredOrders = new Set();

const batchActionDefinitions = {
  collecting_funds: [{ action: "close_collection", label: "Close today's batch early", description: "Stops new paid orders from entering this batch. Normally it closes automatically after the Lagos business day.", roles: ["super_admin", "catalog_admin"] }],
  closed: [{ action: "approve_procurement", label: "Approve for procurement", description: "Confirms vendors have been paid and releases the product checklist to Admin II.", roles: ["super_admin", "catalog_admin"] }],
  settled: [{ action: "approve_procurement", label: "Approve for procurement", description: "Confirms vendors have been paid and releases the product checklist to Admin II.", roles: ["super_admin", "catalog_admin"] }],
  funds_sent_to_procurement: [{ action: "start_procurement", label: "Start procurement", description: "Opens the checklist so each product can be marked purchased or unavailable.", roles: ["procurement_admin"] }],
  procurement_acknowledged: [{ action: "start_procurement", label: "Start procurement", description: "Opens the checklist so each product can be marked purchased or unavailable.", roles: ["procurement_admin"] }],
  purchasing: [{ action: "dispatch", label: "Finish procurement and dispatch", description: "Use this after every checklist item is resolved and the shipment has left China for Nigeria.", roles: ["procurement_admin"] }],
  procurement_complete: [{ action: "dispatch", label: "Finish procurement and dispatch", description: "Confirms the completed procurement has left China for Nigeria.", roles: ["procurement_admin"] }],
  enroute_nigeria: [{ action: "confirm_ready_for_pickup", label: "Confirm received and ready for pickup", description: "Check the received shipment against the product checklist, then enter the buyer pickup details.", roles: ["courier_admin"] }],
  arrived_local: [{ action: "ready_for_pickup", label: "Confirm ready for pickup", description: "Enter the pickup details to notify buyers that their packages are ready.", roles: ["courier_admin"] }]
};

function canUseBatchAction(definition) {
  return definition.roles.includes(state.role);
}

function renderBatchActionButtons(batch) {
  const definitions = batchActionDefinitions[batch.status] || [];
  const transitionButtons = definitions
    .filter(canUseBatchAction)
    .map((definition) => `<button type="button" data-batch-transition="${definition.action}" data-id="${batch.id}">${escapeHtml(definition.label)}</button>`);
  const canViewManifest = ["closed", "settled", "funds_sent_to_procurement", "procurement_acknowledged", "purchasing", "procurement_complete", "enroute_nigeria", "arrived_local", "ready_for_pickup", "completed"].includes(batch.status);
  if (canViewManifest) {
    transitionButtons.push(`<button type="button" class="secondary-button" data-action="purchase-manifest" data-id="${batch.id}">View product checklist</button>`);
  }
  if (isCourierAdmin() && batch.status === "ready_for_pickup" && Number(batch.deliverable_order_count || 0) > 0) {
    transitionButtons.push(`<button type="button" class="secondary-button" data-action="confirm-delivered" data-id="${batch.id}">Deliver</button>`);
  }
  return transitionButtons.join("");
}

function bindBatchWorkflowButtons(root) {
  root.querySelectorAll("[data-batch-transition]").forEach((button) => {
    button.addEventListener("click", () => openBatchTransitionDialog(button.dataset.id, button.dataset.batchTransition));
  });
  root.querySelectorAll("[data-action='purchase-manifest']").forEach((button) => {
    button.addEventListener("click", () => openPurchaseManifest(button.dataset.id));
  });
  root.querySelectorAll("[data-action='confirm-delivered']").forEach((button) => {
    button.addEventListener("click", () => openConfirmDelivered(button.dataset.id));
  });
}

function openBatchTransitionDialog(batchId, action) {
  const batch = state.batches.find((item) => item.id === batchId);
  const definition = (batchActionDefinitions[batch?.status] || []).find((item) => item.action === action);
  if (!batch || !definition || !canUseBatchAction(definition)) return;
  const form = $("batchTransitionForm");
  form.reset();
  form.elements.batch_id.value = batch.id;
  form.elements.action.value = action;
  form.elements.expected_version.value = String(batch.version || 0);
  setText("batchTransitionTitle", definition.label);
  setText("batchTransitionMeta", `${batch.batch_code} · ${prettyBatchStatus(batch.status)} · version ${batch.version || 1}`);
  setText("batchTransitionGuidance", definition.description || "");
  setText("batchTransitionStatus", "");
  const needsFunds = action === "send_procurement_funds";
  const needsArrival = action === "confirm_arrival";
  const needsPickup = ["ready_for_pickup", "confirm_ready_for_pickup"].includes(action);
  const needsManifestCheck = action === "confirm_ready_for_pickup";
  $("transitionAmountField").classList.toggle("hidden", !needsFunds);
  $("transitionCurrencyField").classList.toggle("hidden", !needsFunds);
  $("transitionReferenceField").classList.toggle("hidden", !needsFunds);
  $("transitionLocationField").classList.toggle("hidden", !needsArrival);
  $("transitionPickupLocationField").classList.toggle("hidden", !needsPickup);
  $("transitionPickupPhoneField").classList.toggle("hidden", !needsPickup);
  $("transitionManifestCheckField").classList.toggle("hidden", !needsManifestCheck);
  form.elements.amount.required = needsFunds;
  form.elements.reference.required = needsFunds;
  form.elements.location.required = needsArrival;
  form.elements.pickup_location.required = needsPickup;
  form.elements.pickup_phone.required = needsPickup;
  form.elements.manifest_checked.required = needsManifestCheck;
  $("submitBatchTransitionButton").textContent = definition.label;
  $("batchTransitionDialog").showModal();
}

function closeBatchTransitionDialog() {
  $("batchTransitionDialog").close();
}

async function submitBatchTransition(event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const submitButton = formElement.querySelector('button[type="submit"]');
  const form = new FormData(formElement);
  const batchId = String(form.get("batch_id") || "");
  if (!batchId) return;
  if (submitButton) submitButton.disabled = true;
  try {
    await request(`/api/v1/admin/batches/${batchId}/transitions`, {
      method: "POST",
      body: {
        action: String(form.get("action") || ""),
        expected_version: Number(form.get("expected_version") || 0),
        amount: Number(form.get("amount") || 0),
        currency: String(form.get("currency") || "NGN"),
        reference: String(form.get("reference") || "").trim(),
        location: String(form.get("location") || "").trim(),
        pickup_location: String(form.get("pickup_location") || "").trim(),
        pickup_phone: String(form.get("pickup_phone") || "").trim(),
        manifest_checked: form.get("manifest_checked") === "on",
        notes: String(form.get("notes") || "").trim()
      }
    });
    closeBatchTransitionDialog();
    await loadNamedList("batches", { reset: true });
    $("batchStatus").className = "success";
    setText("batchStatus", "Batch handoff completed successfully.");
  } catch (error) {
    $("batchTransitionStatus").className = "error";
    setText("batchTransitionStatus", error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

function batchLabel(batchId) {
  return state.batches.find((batch) => batch.id === batchId)?.batch_code || batchId;
}

function openPurchaseManifest(batchId) {
  manifestView.batchId = batchId;
  manifestView.query = "";
  $("manifestSearch").value = "";
  $("closeManifestButton").classList.remove("hidden");
  $("printManifestButton")?.classList.remove("hidden");
  $("downloadManifestButton")?.classList.remove("hidden");
  $("purchaseManifestPanel").classList.remove("hidden");
  setText("purchaseManifestStatus", "");
  loadPurchaseManifest({ reset: true }).catch(showManifestError);
  $("purchaseManifestPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadPurchaseManifest({ append = false, reset = false } = {}) {
  if (!manifestView.batchId || (manifestView.loading && append)) return;
  if (reset) manifestView.cursor = "";
  manifestView.loading = true;
  if (!append) setWorkflowLoading("purchaseManifest");
  try {
    const params = new URLSearchParams({ limit: "25" });
    if (manifestView.query) params.set("search", manifestView.query);
    if (append && manifestView.cursor) params.set("cursor", manifestView.cursor);
    const data = await request(`/api/v1/admin/batches/${manifestView.batchId}/purchase-manifest?${params}`);
    manifestView.items = append ? [...manifestView.items, ...(data.items || [])] : (data.items || []);
    manifestView.cursor = data.page?.next_cursor || "";
    if (!append) manifestView.total = Number(data.page?.total || 0);
    manifestView.hasMore = Boolean(data.page?.has_more);
    renderPurchaseManifest();
  } finally {
    manifestView.loading = false;
  }
}

function renderPurchaseManifest() {
  const items = manifestView.items;
  const table = $("purchaseManifestTable");
  const activeBatch = state.batches.find((batch) => batch.id === manifestView.batchId);
  const canEditManifest = isProcurementAdmin() && activeBatch?.status === "purchasing";
  const rows = items.map((item) => {
    const status = item.purchase_status || "pending";
    const resolution = item.exception_resolution || "none";
    const canResolve = canEditManifest && status === "failed" && ["none", "pending"].includes(resolution);
    const imageUrl = displayImageUrl(manifestImageURLs(item)[0] || "");
    const variant = formatManifestDetails(item.variant);
    const supplier = manifestSupplierText(item);
    const hub = manifestHubText(item);
    return `<tr>
      <td><div class="manifest-product">
        ${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : ""}
        <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(manifestDescription(item))}</p></div>
      </div></td>
      <td><strong>${escapeHtml(item.sku)}</strong><br><span class="muted">${escapeHtml(variant || "Standard")}</span></td>
      <td>${format(item.quantity)}<br><span class="muted">CNY ${format(manifestSupplierCost(item))} each</span></td>
      <td>${escapeHtml(supplier)}<br><span class="muted">${escapeHtml(hub)}</span></td>
      <td><strong>${escapeHtml(item.package_label || item.order_id)}</strong><br><span class="muted">${escapeHtml(item.buyer_name)} · ${escapeHtml(item.buyer_phone || item.buyer_email || "-")}</span></td>
      <td><span class="status-pill ${status === "purchased" ? "active" : status === "failed" ? "inactive" : ""}">${escapeHtml(manifestStatusLabel(status))}</span></td>
      <td>${escapeHtml(status === "failed" ? `${resolution}: ${item.purchase_notes || ""}` : "-")}</td>
      <td>${canEditManifest && status === "pending" ? `<div class="table-actions">
        <button type="button" class="secondary-button" data-purchase-status="purchased" data-item-id="${item.item_id}">Purchased</button>
        <button type="button" class="danger-button" data-purchase-status="failed" data-item-id="${item.item_id}">Unavailable</button>
      </div>` : canResolve ? `<button type="button" class="secondary-button" data-purchase-status="failed" data-item-id="${item.item_id}">Update resolution</button>` : "—"}</td>
    </tr>`;
  }).join("");
  table.innerHTML = `<thead><tr><th>Product</th><th>SKU / Variant</th><th>Quantity</th><th>Supplier / Hub</th><th>Package / Buyer</th><th>Procurement</th><th>Exception</th><th>Action</th></tr></thead>
    <tbody>${rows || `<tr><td colspan="8">No matching manifest items.</td></tr>`}</tbody>`;
  $("purchaseManifestCards").innerHTML = items.map((item) => {
    const status = item.purchase_status || "pending";
    const resolution = item.exception_resolution || "none";
    const canResolve = canEditManifest && status === "failed" && ["none", "pending"].includes(resolution);
    const imageUrl = displayImageUrl(manifestImageURLs(item)[0] || "");
    return `<article class="mobile-card">
      <div class="manifest-product">${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="" loading="lazy" />` : ""}<div>
        <h3 class="mobile-card-title">${escapeHtml(item.title)}</h3>
        <p class="mobile-card-meta">${escapeHtml(manifestDescription(item))}</p>
      </div></div>
      <p class="mobile-card-meta"><strong>${escapeHtml(item.sku)}</strong> · ${escapeHtml(formatManifestDetails(item.variant) || "Standard")}</p>
      <p class="mobile-card-meta">Quantity ${format(item.quantity)} · CNY ${format(manifestSupplierCost(item))} each</p>
      <p class="mobile-card-meta">Supplier: ${escapeHtml(manifestSupplierText(item))}</p>
      <p class="mobile-card-meta">Hub: ${escapeHtml(manifestHubText(item))}</p>
      <p class="mobile-card-meta">Package: ${escapeHtml(item.package_label || item.order_id)} · ${escapeHtml(item.buyer_name)}</p>
      <p class="mobile-card-meta">Procurement: ${escapeHtml(manifestStatusLabel(status))}</p>
      ${status === "failed" ? `<p class="mobile-card-meta">${escapeHtml(`${resolution}: ${item.purchase_notes || ""}`)}</p>` : ""}
      ${canEditManifest && status === "pending" ? `<div class="mobile-card-actions">
        <button type="button" class="secondary-button" data-purchase-status="purchased" data-item-id="${item.item_id}">Purchased</button>
        <button type="button" class="danger-button" data-purchase-status="failed" data-item-id="${item.item_id}">Unavailable</button>
      </div>` : canResolve ? `<div class="mobile-card-actions"><button type="button" class="secondary-button" data-purchase-status="failed" data-item-id="${item.item_id}">Update resolution</button></div>` : ""}
    </article>`;
  }).join("");
  for (const root of [table, $("purchaseManifestCards")]) {
    root.querySelectorAll("[data-purchase-status]").forEach((button) => {
      button.addEventListener("click", () => confirmPurchaseItem(button.dataset.itemId, button.dataset.purchaseStatus));
    });
  }
  setText("purchaseManifestMeta", `${batchLabel(manifestView.batchId)} · complete ordered-product checklist`);
  setText("manifestSummary", `Showing ${items.length} of ${manifestView.total} matching items.`);
  $("loadMoreManifestButton").classList.toggle("hidden", !manifestView.hasMore);
}

function formatManifestDetails(details) {
  if (!details || typeof details !== "object") return "";
  return Object.entries(details)
    .filter(([, value]) => value !== null && value !== "")
    .map(([key, value]) => `${key.replaceAll("_", " ")}: ${typeof value === "object" ? JSON.stringify(value) : value}`)
    .join(" · ");
}

function manifestSupplierText(item) {
  const factory = item.product_snapshot?.factory_details || item.factory_details || {};
  return formatManifestDetails(factory) || "Supplier details not recorded";
}

function manifestHubText(item) {
  const hub = item.product_snapshot?.origin_hub || {};
  return [hub.code || item.origin_hub_code, hub.name || item.origin_hub_name, hub.city || item.origin_hub_city, hub.address || item.origin_hub_address].filter(Boolean).join(" · ") || "No origin hub recorded";
}

function manifestDescription(item) {
  return item.product_snapshot?.description || item.description || "No description";
}

function manifestImageURLs(item) {
  const images = item.product_snapshot?.image_urls;
  return Array.isArray(images) ? images : (item.image_urls || []);
}

function manifestSupplierCost(item) {
  return Number(item.product_snapshot?.supplier_cost_rmb ?? item.supplier_cost_rmb ?? 0);
}

function manifestStatusLabel(status) {
  return status === "failed" ? "Unavailable" : status === "purchased" ? "Purchased" : "Pending";
}

function manifestBuyerAddress(item) {
  return [item.buyer_address, item.buyer_city, item.buyer_state, item.buyer_postal_code]
    .filter(Boolean)
    .join(", ") || "No address recorded";
}

async function fetchCompletePurchaseManifest(maxItems) {
  if (!manifestView.batchId) throw new Error("Select a batch first.");
  const items = [];
  let cursor = "";
  let pageCount = 0;
  do {
    const params = new URLSearchParams({ limit: "100" });
    if (cursor) params.set("cursor", cursor);
    const data = await request(`/api/v1/admin/batches/${manifestView.batchId}/purchase-manifest?${params}`);
    const pageItems = Array.isArray(data.items) ? data.items : [];
    const total = Number(data.page?.total || data.total_items || 0);
    if (total > maxItems) {
      throw new Error(`This batch has ${total} items. Narrow the export before continuing.`);
    }
    items.push(...pageItems);
    cursor = data.page?.has_more ? (data.page?.next_cursor || "") : "";
    pageCount += 1;
    if (pageCount > Math.ceil(maxItems / 100) + 1) {
      throw new Error("Manifest export stopped because pagination did not terminate safely.");
    }
  } while (cursor);
  return items;
}

async function printPurchaseManifest() {
  if (!manifestView.batchId) return;
  const popup = window.open("", "_blank");
  if (!popup) {
    showManifestError(new Error("Allow pop-ups for this admin site, then try again."));
    return;
  }
  popup.document.write("<!doctype html><title>Preparing manifest</title><p style='font-family:sans-serif;padding:24px'>Preparing secure packing manifest...</p>");
  try {
    setText("purchaseManifestStatus", "Preparing full printable manifest...");
    const items = await fetchCompletePurchaseManifest(2500);
    const batchCode = batchLabel(manifestView.batchId);
    const cards = items.map((item, index) => {
      const imageUrl = displayImageUrl(manifestImageURLs(item)[0] || "");
      const variant = formatManifestDetails(item.variant) || "Standard";
      return `<article class="packing-card">
        <div class="sequence">Item ${index + 1} of ${items.length}</div>
        <header><div><small>Batch</small><strong>${escapeHtml(batchCode)}</strong></div><div><small>Package</small><strong>${escapeHtml(item.package_label || item.order_id)}</strong></div></header>
        <section class="product">${imageUrl ? `<img src="${escapeHtml(imageUrl)}" alt="Product image" />` : `<div class="image-placeholder">No image</div>`}<div><h2>${escapeHtml(item.title)}</h2><p>${escapeHtml(manifestDescription(item))}</p><p><b>SKU:</b> ${escapeHtml(item.sku)}</p><p><b>Variant:</b> ${escapeHtml(variant)}</p><p class="quantity">Quantity: ${escapeHtml(item.quantity)}</p></div></section>
        <div class="details"><p><b>Buyer:</b> ${escapeHtml(item.buyer_name)}</p><p><b>Phone:</b> ${escapeHtml(item.buyer_phone || "Not recorded")}</p><p><b>Email:</b> ${escapeHtml(item.buyer_email || "Not recorded")}</p><p><b>Address:</b> ${escapeHtml(manifestBuyerAddress(item))}</p></div>
        <div class="details"><p><b>Supplier:</b> ${escapeHtml(manifestSupplierText(item))}</p><p><b>Origin hub:</b> ${escapeHtml(manifestHubText(item))}</p><p><b>Unit cost:</b> CNY ${escapeHtml(format(manifestSupplierCost(item)))}</p><p><b>Procurement:</b> ${escapeHtml(manifestStatusLabel(item.purchase_status || "pending"))}</p></div>
        ${item.purchase_notes ? `<p class="notes"><b>Notes:</b> ${escapeHtml(item.purchase_notes)}</p>` : ""}
      </article>`;
    }).join("");
    popup.document.open();
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(batchCode)} packing manifest</title><style>
      *{box-sizing:border-box}body{margin:0;background:#eef3f1;color:#17211f;font:13px/1.4 Arial,sans-serif}.toolbar{position:sticky;top:0;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:14px 20px;background:#0f3d35;color:#fff}.toolbar button{padding:10px 16px;border:0;border-radius:7px;font-weight:700}.summary{padding:16px 20px;background:#fff;border-bottom:1px solid #dfe7e4}.manifest{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px}.packing-card{position:relative;break-inside:avoid;background:#fff;border:1px solid #b9c9c4;border-radius:10px;padding:14px;min-height:390px}.sequence{position:absolute;right:12px;top:10px;color:#66736f;font-size:10px}.packing-card header{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-right:70px;border-bottom:2px solid #0f3d35;padding-bottom:10px}.packing-card header div{display:grid}.packing-card small{color:#66736f;text-transform:uppercase}.product{display:grid;grid-template-columns:105px 1fr;gap:12px;padding:12px 0}.product img,.image-placeholder{width:105px;height:105px;object-fit:contain;border:1px solid #dfe7e4;border-radius:8px}.image-placeholder{display:grid;place-items:center;color:#77827f}.product h2{font-size:17px;margin:0 0 5px}.product p,.details p{margin:3px 0}.quantity{display:inline-block;background:#ffeded;color:#a6202d;font-size:16px;font-weight:800;padding:5px 9px;border-radius:6px}.details{border-top:1px solid #dfe7e4;padding-top:8px;margin-top:7px}.notes{padding:7px;background:#fff8db;border-radius:6px}@media(max-width:760px){.manifest{grid-template-columns:1fr}}@media print{body{background:#fff}.toolbar{display:none}.summary{padding:0 0 8px}.manifest{padding:0;gap:7mm;grid-template-columns:repeat(2,1fr)}.packing-card{border-radius:0;min-height:125mm;page-break-inside:avoid}}
    </style></head><body><div class="toolbar"><strong>Atlantic Express packing manifest</strong><button onclick="window.print()">Print / save PDF</button></div><div class="summary"><h1>${escapeHtml(batchCode)}</h1><p>${items.length} product records · generated ${escapeHtml(new Date().toLocaleString())}</p></div><main class="manifest">${cards || "<p>No products in this batch.</p>"}</main></body></html>`);
    popup.document.close();
    popup.focus();
    setText("purchaseManifestStatus", `Printable manifest ready: ${items.length} product records.`);
  } catch (error) {
    popup.close();
    showManifestError(error);
  }
}

function manifestCSVCell(value) {
  let text = String(value ?? "");
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

async function downloadPurchaseManifest() {
  if (!manifestView.batchId) return;
  try {
    setText("purchaseManifestStatus", "Preparing complete CSV manifest...");
    const items = await fetchCompletePurchaseManifest(20000);
    const headers = ["Batch", "Package", "Product", "SKU", "Variant", "Quantity", "Unit price NGN", "Unit cost CNY", "Image URL", "Supplier", "Origin hub", "Buyer", "Phone", "Email", "Address", "Procurement", "Notes"];
    const batchCode = batchLabel(manifestView.batchId);
    const rows = items.map((item) => [batchCode, item.package_label || item.order_id, item.title, item.sku, formatManifestDetails(item.variant) || "Standard", item.quantity, item.unit_price, manifestSupplierCost(item), displayImageUrl(manifestImageURLs(item)[0] || ""), manifestSupplierText(item), manifestHubText(item), item.buyer_name, item.buyer_phone, item.buyer_email, manifestBuyerAddress(item), manifestStatusLabel(item.purchase_status || "pending"), item.purchase_notes]);
    const csv = [headers, ...rows].map((row) => row.map(manifestCSVCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${String(batchCode).replace(/[^a-z0-9_-]+/gi, "-")}-packing-manifest.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setText("purchaseManifestStatus", `Downloaded ${items.length} product records.`);
  } catch (error) {
    showManifestError(error);
  }
}

async function confirmPurchaseItem(itemId, purchaseStatus) {
  if (purchaseStatus === "failed") {
    openManifestExceptionDialog(itemId);
    return;
  }
  try {
    await request(`/api/v1/admin/batches/${manifestView.batchId}/purchase-confirm`, {
      method: "POST",
      body: {
        items: [{
          order_item_id: itemId,
          purchase_status: purchaseStatus,
          purchase_notes: "",
          exception_resolution: "none"
        }]
      }
    });
    setText("purchaseManifestStatus", `Item marked as ${purchaseStatus}.`);
    await loadPurchaseManifest({ reset: true });
  } catch (error) {
    showManifestError(error);
  }
}

function openManifestExceptionDialog(itemId) {
  const item = manifestView.items.find((entry) => entry.item_id === itemId);
  if (!item) return;
  const form = $("manifestExceptionForm");
  form.reset();
  form.elements.item_id.value = itemId;
  form.elements.purchase_notes.value = item.purchase_notes || "";
  form.elements.exception_resolution.value = ["pending", "refunded", "substituted", "cancelled"].includes(item.exception_resolution)
    ? item.exception_resolution
    : "pending";
  setText("manifestExceptionMeta", `${item.title} · ${item.sku} · quantity ${item.quantity}`);
  setText("manifestExceptionStatus", "");
  $("manifestExceptionDialog").showModal();
}

function closeManifestExceptionDialog() {
  $("manifestExceptionDialog").close();
}

async function submitManifestException(event) {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const submitButton = formElement.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = true;
  try {
    await request(`/api/v1/admin/batches/${manifestView.batchId}/purchase-confirm`, {
      method: "POST",
      body: {
        items: [{
          order_item_id: String(form.get("item_id") || ""),
          purchase_status: "failed",
          purchase_notes: String(form.get("purchase_notes") || "").trim(),
          exception_resolution: String(form.get("exception_resolution") || "pending")
        }]
      }
    });
    closeManifestExceptionDialog();
    setText("purchaseManifestStatus", "Unavailable product and resolution saved.");
    await loadPurchaseManifest({ reset: true });
  } catch (error) {
    setText("manifestExceptionStatus", error.message);
  } finally {
    if (submitButton) submitButton.disabled = false;
  }
}

function showManifestError(error) {
  $("purchaseManifestStatus").className = "error";
  setText("purchaseManifestStatus", error.message);
}

$("closeManifestButton").addEventListener("click", () => {
  manifestView.batchId = "";
  manifestView.items = [];
  $("closeManifestButton").classList.add("hidden");
  $("printManifestButton")?.classList.add("hidden");
  $("downloadManifestButton")?.classList.add("hidden");
  $("purchaseManifestPanel").classList.add("hidden");
  setText("purchaseManifestMeta", "Select a closed or active batch to view its ordered products.");
  $("purchaseManifestTable").innerHTML = "";
  $("purchaseManifestCards").innerHTML = "";
});
$("loadMoreManifestButton").addEventListener("click", () => loadPurchaseManifest({ append: true }).catch(showManifestError));
$("printManifestButton")?.addEventListener("click", printPurchaseManifest);
$("downloadManifestButton")?.addEventListener("click", downloadPurchaseManifest);
$("manifestSearch").addEventListener("input", debounce(() => {
  manifestView.query = $("manifestSearch").value.trim();
  loadPurchaseManifest({ reset: true }).catch(showManifestError);
}, 250));

function openConfirmDelivered(batchId) {
  deliveryView.batchId = batchId;
  deliveryView.query = "";
  selectedDeliveredOrders.clear();
  $("deliveredOrdersSearch").value = "";
  setText("confirmDeliveredStatus", "");
  $("confirmDeliveredPanel").classList.remove("hidden");
  loadDeliveredOrders({ reset: true }).catch(showDeliveryError);
  $("confirmDeliveredPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadDeliveredOrders({ append = false, reset = false } = {}) {
  if (!deliveryView.batchId || (deliveryView.loading && append)) return;
  if (reset) deliveryView.cursor = "";
  deliveryView.loading = true;
  if (!append) setWorkflowLoading("deliveredOrders");
  try {
    const params = new URLSearchParams({ limit: "25", deliverable: "true" });
    if (deliveryView.query) params.set("search", deliveryView.query);
    if (append && deliveryView.cursor) params.set("cursor", deliveryView.cursor);
    const data = await request(`/api/v1/admin/batches/${deliveryView.batchId}/orders?${params}`);
    deliveryView.orders = append ? [...deliveryView.orders, ...(data.orders || [])] : (data.orders || []);
    deliveryView.cursor = data.page?.next_cursor || "";
    if (!append) deliveryView.total = Number(data.page?.total || 0);
    deliveryView.hasMore = Boolean(data.page?.has_more);
    renderDeliveredOrders();
  } finally {
    deliveryView.loading = false;
  }
}

function renderDeliveredOrders() {
  const orders = deliveryView.orders;
  const row = (order) => `<label class="selection-row">
    <input type="checkbox" data-delivery-order="${order.id}" ${selectedDeliveredOrders.has(order.id) ? "checked" : ""} />
    <span>${escapeHtml(order.email || "-")} · ${escapeHtml(order.package_label || "-")} · ${escapeHtml(order.stage || "-")}</span>
  </label>`;
  $("deliveredOrdersTable").innerHTML = `<thead><tr><th>Select order</th><th>Amount</th><th>Status</th></tr></thead>
    <tbody>${orders.map((order) => `<tr><td>${row(order)}</td><td>${escapeHtml(order.currency)} ${format(order.total_amount)}</td><td>${escapeHtml(order.status)}</td></tr>`).join("")
      || `<tr><td colspan="3">No matching deliverable orders.</td></tr>`}</tbody>`;
  $("deliveredOrdersCards").innerHTML = orders.map((order) => `<article class="mobile-card">${row(order)}
    <p class="mobile-card-meta">${escapeHtml(order.currency)} ${format(order.total_amount)} · ${escapeHtml(order.status)}</p></article>`).join("");
  for (const root of [$("deliveredOrdersTable"), $("deliveredOrdersCards")]) {
    root.querySelectorAll("[data-delivery-order]").forEach((checkbox) => {
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) selectedDeliveredOrders.add(checkbox.dataset.deliveryOrder);
        else selectedDeliveredOrders.delete(checkbox.dataset.deliveryOrder);
        syncDeliverySelection();
      });
    });
  }
  setText("confirmDeliveredMeta", `${batchLabel(deliveryView.batchId)} deliverable orders`);
  setText("deliveredOrdersSummary", `Showing ${orders.length} of ${deliveryView.total} matching orders.`);
  $("loadMoreDeliveredButton").classList.toggle("hidden", !deliveryView.hasMore);
  syncDeliverySelection();
}

function syncDeliverySelection() {
  document.querySelectorAll("[data-delivery-order]").forEach((checkbox) => {
    checkbox.checked = selectedDeliveredOrders.has(checkbox.dataset.deliveryOrder);
  });
  $("confirmDeliveredButton").classList.toggle("hidden", selectedDeliveredOrders.size === 0);
  $("confirmDeliveredButton").textContent = `Mark ${selectedDeliveredOrders.size} selected as delivered`;
}

function showDeliveryError(error) {
  $("confirmDeliveredStatus").className = "error";
  setText("confirmDeliveredStatus", error.message);
}

$("loadMoreDeliveredButton").addEventListener("click", () => loadDeliveredOrders({ append: true }).catch(showDeliveryError));
$("deliveredOrdersSearch").addEventListener("input", debounce(() => {
  deliveryView.query = $("deliveredOrdersSearch").value.trim();
  loadDeliveredOrders({ reset: true }).catch(showDeliveryError);
}, 250));
$("confirmDeliveredButton").addEventListener("click", async () => {
  if (!selectedDeliveredOrders.size) return;
  try {
    const data = await request("/api/v1/admin/batches/confirm-delivered", {
      method: "POST",
      body: { batch_id: deliveryView.batchId, order_ids: [...selectedDeliveredOrders] }
    });
    selectedDeliveredOrders.clear();
    setText("confirmDeliveredStatus", `${data.count || 0} orders marked delivered; buyers notified.`);
    await loadDeliveredOrders({ reset: true });
  } catch (error) {
    showDeliveryError(error);
  }
});

function setWorkflowLoading(prefix) {
  $(`${prefix}Table`).innerHTML = `<tbody><tr><td><span class="skeleton-line"></span></td></tr></tbody>`;
  $(`${prefix}Cards`).innerHTML = `<article class="mobile-card"><span class="skeleton-line"></span></article>`;
}

function prettyBatchStatus(value) {
  const labels = {
    collecting_funds: "Collecting today's paid orders",
    closed: "Waiting for procurement approval",
    settled: "Waiting for procurement approval",
    funds_sent_to_procurement: "Approved - waiting for Admin II",
    procurement_acknowledged: "Approved - waiting for Admin II",
    purchasing: "Admin II procuring products",
    procurement_complete: "Procurement complete - awaiting dispatch",
    enroute_nigeria: "En route to Nigeria",
    arrived_local: "Received in Nigeria - preparing pickup",
    sorted: "Ready for buyer pickup",
    ready_for_pickup: "Ready for buyer pickup",
    completed: "Completed"
  };
  return labels[value] || String(value || "").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function batchChecklistSummary(batch) {
  const purchased = Number(batch.purchased_items || 0);
  const pending = Number(batch.pending_items || 0);
  const failed = Number(batch.failed_items || 0);
  return `${purchased} purchased · ${pending} pending · ${failed} unavailable`;
}

function prettyRole(value) {
  return roleLabel(value);
}

function prettyTransportMode(value) {
  return String(value || "").toUpperCase();
}

function parseImageUrls(value) {
  return String(value || "")
    .split("\n")
    .map((url) => url.trim())
    .filter(Boolean);
}

function renderEditImagePreview(urls) {
  const container = $("editImagePreviewList");
  if (!container) return;
  const cleanUrls = (urls || []).filter(Boolean);
  if (!cleanUrls.length) {
    container.innerHTML = `<span class="muted">No images saved for this product.</span>`;
    return;
  }
  container.innerHTML = cleanUrls
    .map((url) => {
      const src = displayImageUrl(url);
      return `
        <figure class="image-preview-item">
          <img src="${escapeHtml(src)}" alt="" loading="lazy" />
          <figcaption>${escapeHtml(shortUrl(url))}</figcaption>
        </figure>
      `;
    })
    .join("");
}

function displayImageUrl(rawUrl) {
  const raw = String(rawUrl || "").trim();
  if (!raw) return "";
  if (raw.startsWith("user-uploads/")) {
    return `${state.apiUrl}/api/v1/public/images/view/${encodeKeyPath(raw)}`;
  }
  const marker = "/api/v1/public/images/view/";
  const markerIndex = raw.indexOf(marker);
  if (markerIndex >= 0) {
    return `${state.apiUrl}${raw.slice(markerIndex)}`;
  }
  if (/^https:\/\/[^/]+\.s3[.-][^/]*amazonaws\.com\//i.test(raw)) {
    try {
      const url = new URL(raw);
      return `${state.apiUrl}/api/v1/public/images/view/${encodeKeyPath(decodeURIComponent(url.pathname.replace(/^\/+/, "")))}`;
    } catch {
      return raw;
    }
  }
  return raw;
}

function encodeKeyPath(key) {
  return String(key || "")
    .replace(/^\/+/, "")
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function shortUrl(url) {
  const value = String(url || "");
  if (value.length <= 42) return value;
  return `${value.slice(0, 20)}...${value.slice(-16)}`;
}

function updateSkuPreview() {
  const skuInput = productForm.elements.sku;
  if (skuInput.value.trim()) return;
  const title = String(productForm.elements.title.value || "");
  const category = String(productForm.elements.category.value || "");
  skuInput.placeholder = title ? `${categoryPrefixes[category] || "PRD"}-${slugPart(title)}-AUTO` : "Auto-generated if blank";
}

function slugPart(value) {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 12);
}

function renderTable(id, columns, rows) {
  const table = $(id);
  table.innerHTML = "";
  const thead = document.createElement("thead");
  thead.innerHTML = `<tr>${columns.map((column) => `<th>${label(column)}</th>`).join("")}</tr>`;
  const tbody = document.createElement("tbody");
  tbody.innerHTML = rows
    .map((row) => `<tr>${columns.map((column) => {
      const value = escapeHtml(format(row[column]));
      return ["status", "payment_status", "refund_status", "chargeback_status", "settlement_status"].includes(column)
        ? `<td><span class="status-pill" data-status="${escapeHtml(String(row[column] || "unknown").toLowerCase())}">${value}</span></td>`
        : `<td>${value}</td>`;
    }).join("")}</tr>`)
    .join("");
  table.append(thead, tbody);
}

function label(value) {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function format(value) {
  if (value === null || value === undefined || value === "") {
    return "-";
  }
  if (typeof value === "number") {
    return new Intl.NumberFormat("en-NG").format(value);
  }
  if (typeof value === "string" && value.includes("T")) {
    return new Date(value).toLocaleString();
  }
  return String(value);
}

function escapeHtml(value) {
  var s = String(value);
  var map = {38: "amp", 60: "lt", 62: "gt", 34: "quot", 39: "#39"};
  return s.replace(/[&<>"']/g, function(m) { return "&" + map[m.charCodeAt(0)] + ";"; });
}

// ---- Support Tickets ----
let currentTicketId = null;
let ticketRequestSequence = 0;
let ticketListSequence = 0;
const ticketCache=PortalChatHistory.create();
let ticketHistory = [];
let ticketCursor = "";
let ticketListCursor = "";
let ticketListBusy = false;

$("reloadTicketsButton").addEventListener("click", () => loadTickets("", true));
$("ticketStatusFilter").addEventListener("change", () => { ticketListSequence++; ticketListBusy = false; ticketListCursor = ""; state.supportTickets = []; renderTicketsTable([]); loadTickets("", true); });
$("earlierTicketsButton").addEventListener("click", () => loadTickets(ticketListCursor));
$("closeTicketView").addEventListener("click", () => {
  currentTicketId = null;
  $("ticketMessages").classList.add("hidden");
});
$("sendTicketReply").addEventListener("click", sendTicketReply);

async function loadTickets(cursor = "", reset = false) {
  if (ticketListBusy) return;
  ticketListBusy = true;
  const seq = ++ticketListSequence; const authToken = state.token;
  const filter = $("ticketStatusFilter").value;
  $("earlierTicketsButton").disabled = true;
  setText("ticketListStatus", "Loading conversations…");
  try {
    const data = await request(`/api/v1/admin/support/tickets?limit=50&status=${encodeURIComponent(filter)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (seq !== ticketListSequence || authToken !== state.token) return;
    const hadHistory = state.supportTickets.length > 0;
    const merged = new Map(); [...(reset ? [] : state.supportTickets), ...(data.tickets || [])].forEach(ticket => merged.set(ticket.id, ticket));
    state.supportTickets = [...merged.values()].filter(ticket => filter === "all" || ticket.status === filter).sort((a,b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
    if (cursor || reset || !hadHistory) ticketListCursor = data.next_cursor || "";
    renderTicketsTable(state.supportTickets);
    $("earlierTicketsButton").classList.toggle("hidden", !ticketListCursor);
    setText("ticketListStatus", `${state.supportTickets.length} conversations shown.`);
  } catch (error) {
    if (seq === ticketListSequence && authToken === state.token) setText("ticketListStatus", error.message);
  } finally {
    if (seq === ticketListSequence) { ticketListBusy = false; $("earlierTicketsButton").disabled = false; }
  }
}

function renderTicketsTable(tickets) {
  const table = $("ticketsTable");
  if (!table) return;
  table.innerHTML = "";
  const thead = document.createElement("thead");
  thead.innerHTML = `<tr><th>Subject</th><th>User</th><th>Status</th><th>Created</th><th>Actions</th></tr>`;
  const tbody = document.createElement("tbody");
  if (!tickets.length) {
    tbody.innerHTML = `<tr><td colspan="5">No support tickets yet.</td></tr>`;
    table.append(thead, tbody);
    renderTicketCards(tickets);
    return;
  }
  for (const ticket of tickets) {
    const row = document.createElement("tr");
    row.classList.toggle("chat-unread",!!ticket.unread_count);
    row.innerHTML = `
      <td>${escapeHtml(ticket.subject)}${ticket.unread_count ? ` <strong>${ticket.unread_count} unread</strong>` : ""}</td>
      <td>${escapeHtml(ticket.user_email)}</td>
      <td><span class="status-pill ${ticket.status === 'open' ? 'active' : ticket.status === 'responded' ? '' : 'inactive'}" data-status="${escapeHtml(ticket.status)}">${escapeHtml(ticket.status)}</span></td>
      <td>${format(ticket.created_at)}</td>
      <td class="table-actions">
        <button type="button" class="secondary-button" data-action="view-ticket" data-id="${ticket.id}" data-subject="${escapeHtml(ticket.subject)}">View</button>
        <button type="button" class="danger-button" data-action="close-ticket" data-id="${ticket.id}">Close</button>
      </td>
    `;
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  table.querySelectorAll("[data-action='view-ticket']").forEach((btn) => {
    btn.addEventListener("click", () => openTicketView(btn.dataset.id, btn.dataset.subject));
  });
  table.querySelectorAll("[data-action='close-ticket']").forEach((btn) => {
    btn.addEventListener("click", () => closeTicket(btn.dataset.id));
  });
  renderTicketCards(tickets);
}

function renderTicketCards(tickets) {
  const container = $("ticketsCards");
  if (!container) return;
  if (!tickets.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No support tickets yet.</p></article>`;
    return;
  }
  container.innerHTML = tickets.map(t => `
    <article class="mobile-card${t.unread_count ? ' chat-unread' : ''}">
      <h3 class="mobile-card-title">${escapeHtml(t.subject)}${t.unread_count ? ` - ${t.unread_count} unread` : ""}</h3>
      <p class="mobile-card-meta">${escapeHtml(t.user_email)} · <span class="status-pill ${t.status === 'open' ? 'active' : t.status === 'responded' ? '' : 'inactive'}" data-status="${escapeHtml(t.status)}">${escapeHtml(t.status)}</span></p>
      <p class="mobile-card-meta">${format(t.created_at)}</p>
      <div class="mobile-card-actions">
        <button type="button" class="secondary-button" data-action="view-ticket" data-id="${t.id}" data-subject="${escapeHtml(t.subject)}">View</button>
        <button type="button" class="danger-button" data-action="close-ticket" data-id="${t.id}">Close</button>
      </div>
    </article>
  `).join("");
  container.querySelectorAll("[data-action='view-ticket']").forEach((btn) => {
    btn.addEventListener("click", () => openTicketView(btn.dataset.id, btn.dataset.subject));
  });
  container.querySelectorAll("[data-action='close-ticket']").forEach((btn) => {
    btn.addEventListener("click", () => closeTicket(btn.dataset.id));
  });
}

function renderTicketHistory(ticketId,subject) {
    const ticket = state.supportTickets.find(item => item.id === ticketId);
    const messages = ticketHistory.length ? ticketHistory : (ticket?.message ? [{ sender_type: "user", message: ticket.message, created_at: ticket.created_at }] : []);
    const container = $("ticketMessagesList");
    container.innerHTML = messages.length ? messages.map(m => `
      <div data-receipt-message="${escapeHtml(m.id||'')}" class="support-chat-bubble ${m.sender_type==='admin'?'support-outgoing':'support-incoming'}" style="margin-bottom:12px;padding:12px;border-radius:8px;background:${m.sender_type === 'admin' ? '#EAF8F2' : '#FFFFFF'};border:1px solid #D9E0DD;">
        <p style="font-weight:700;font-size:12px;color:#66736F;margin-bottom:4px;">${m.sender_type === 'admin' ? 'Admin' : 'User'}</p>
        <p style="color:#191919;font-size:14px;">${escapeHtml(m.message)}</p>
        <p style="font-size:11px;color:#8C8C8C;margin-top:4px;">${format(m.created_at)}${globalThis.AtlMessageReceipts?.render(m.id,m.sender_type==='admin')||''}</p>
      </div>
    `).join("") : `<p style="color:#66736F;">This ticket has no message content. Reload the ticket list, then try again.</p>`;
    if (ticketCursor) { const earlier = document.createElement("button"); earlier.textContent = "Load earlier messages"; earlier.onclick = () => openTicketView(ticketId,subject,ticketCursor); container.prepend(earlier); }
}

async function openTicketView(ticketId, subject, cursor = "") {
  const seq = ++ticketRequestSequence; const authToken = state.token;
  if (currentTicketId !== ticketId) {const cached=ticketCache.get(authToken,ticketId);ticketHistory=cached?.messages || [];ticketCursor=cached?.cursor || "";$("ticketMessagesList").textContent="Loading conversation...";if(cached)renderTicketHistory(ticketId,subject);}
  currentTicketId = ticketId;
  setText("ticketSubject", subject);
  $("ticketMessages").classList.remove("hidden");
  setText("ticketStatus", "");
  try {
    const data = await request(`/api/v1/admin/support/tickets/${ticketId}/messages?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (seq !== ticketRequestSequence || currentTicketId !== ticketId || authToken !== state.token) return;
    const hadHistory = ticketHistory.length > 0;
    const merged = new Map(); [...ticketHistory, ...(data.messages || [])].forEach(message => merged.set(message.id || `${message.created_at}:${message.message}`,message));
    ticketHistory = [...merged.values()].sort((a,b) => a.created_at.localeCompare(b.created_at) || String(a.id).localeCompare(String(b.id)));
    if (cursor || !hadHistory) ticketCursor = data.next_cursor || "";
    renderTicketHistory(ticketId,subject);
    ticketCache.put(authToken,ticketId,ticketHistory,ticketCursor);
    const newest=(data.messages || []).at(-1);
    if(newest?.id && !document.hidden && state.activeTab === "support") {
      const read=await request(`/api/v1/admin/support/tickets/${ticketId}/read`,{method:"POST",body:{message_id:newest.id}});
      if(seq === ticketRequestSequence && authToken === state.token && currentTicketId === ticketId) {
        state.supportTickets=state.supportTickets.map(item=>item.id===ticketId?{...item,unread_count:read.unread_count || 0}:item);
        renderTicketsTable(state.supportTickets);
      }
    }


  } catch (error) { if (seq === ticketRequestSequence && authToken === state.token) setText("ticketStatus", error.message); }
}

async function sendTicketReply() {
  if (!currentTicketId) return;
  const message = $("ticketReplyInput").value.trim();
  if (!message) return;
  setText("ticketStatus", "");
  try {
    await request(`/api/v1/admin/support/tickets/${currentTicketId}/reply`, {
      method: "POST",
      body: { message }
    });
    $("ticketReplyInput").value = "";
    await openTicketView(currentTicketId, $("ticketSubject").textContent);
    await loadTickets();
  } catch (error) {
    setText("ticketStatus", error.message);
  }
}

async function closeTicket(ticketId) {
  if (!confirm("Close this ticket?")) return;
  try {
    await request(`/api/v1/admin/support/tickets/${ticketId}/close`, { method: "POST" });
    if (currentTicketId === ticketId) {
      currentTicketId = null;
      $("ticketMessages").classList.add("hidden");
    }
    await loadTickets();
  } catch (error) {
    setText("ticketStatus", error.message);
  }
}

// ---- Analytics ----
$("reloadAnalyticsButton").addEventListener("click", loadAnalytics);

async function loadAnalytics() {
  return window.AtlAdminAnalytics?.load();
}

// ---- Complaints ----
$("reloadComplaintsButton").addEventListener("click", loadComplaints);
$("complaintForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const button = formElement.querySelector('button[type="submit"]');
  if (button.disabled) return;
  const form = new FormData(formElement);
  button.disabled = true;
  setText("complaintStatus", "");
  try {
    await request("/api/v1/admin/analytics/complaints", {
      method: "POST",
      body: {
        order_id: form.get("order_id"),
        product_id: form.get("product_id"),
        user_email: String(form.get("user_email") || "").trim(),
        description: form.get("description"),
        refund_amount: Number(form.get("refund_amount") || 0)
      }
    });
    formElement.reset();
    clearFormDraft(formElement);
    setText("complaintStatus", "Complaint logged.");
    $("complaintStatus").className = "success";
    await loadComplaints();
  } catch (error) {
    $("complaintStatus").className = "error";
    setText("complaintStatus", error.message);
  } finally {
    button.disabled = false;
  }
});

async function loadComplaints() {
  try {
    const data = await request("/api/v1/admin/analytics/complaints");
    renderComplaintsTable(data.complaints || []);
  } catch (error) {
    setText("complaintStatus", error.message);
  }
}

function renderComplaintsTable(complaints) {
  const table = $("complaintsTable");
  if (!table) return;
  table.innerHTML = "";
  const thead = document.createElement("thead");
  thead.innerHTML = `<tr><th>Product</th><th>User</th><th>Description</th><th>Refund</th><th>Status</th><th>Date</th><th>Actions</th></tr>`;
  const tbody = document.createElement("tbody");
  if (!complaints.length) {
    tbody.innerHTML = `<tr><td colspan="7">No complaints yet.</td></tr>`;
    table.append(thead, tbody);
    renderComplaintCards(complaints);
    return;
  }
  for (const c of complaints) {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(c.product_title)}</td>
      <td>${escapeHtml(c.user_email)}</td>
      <td>${escapeHtml(c.description)}</td>
      <td>NGN ${format(c.refund_amount)}</td>
      <td><span class="status-pill ${c.status === 'resolved' ? 'active' : ''}">${escapeHtml(c.status)}</span></td>
      <td>${format(c.created_at)}</td>
      <td class="table-actions">${c.status === 'unresolved' ? `<button type="button" class="secondary-button" data-action="resolve-complaint" data-id="${c.id}">Resolve</button>` : '-'}</td>
    `;
    tbody.appendChild(row);
  }
  table.append(thead, tbody);
  table.querySelectorAll("[data-action='resolve-complaint']").forEach(btn => {
    btn.addEventListener("click", () => resolveComplaint(btn.dataset.id));
  });
  renderComplaintCards(complaints);
}

function renderComplaintCards(complaints) {
  const container = $("complaintsCards");
  if (!container) return;
  if (!complaints.length) {
    container.innerHTML = `<article class="mobile-card"><p class="mobile-card-meta">No complaints yet.</p></article>`;
    return;
  }
  container.innerHTML = complaints.map(c => `
    <article class="mobile-card">
      <h3 class="mobile-card-title">${escapeHtml(c.product_title)}</h3>
      <p class="mobile-card-meta">${escapeHtml(c.user_email)} · NGN ${format(c.refund_amount)}</p>
      <p class="mobile-card-meta">${escapeHtml(c.description)}</p>
      <p class="mobile-card-meta"><span class="status-pill ${c.status === 'resolved' ? 'active' : ''}">${escapeHtml(c.status)}</span> · ${format(c.created_at)}</p>
      ${c.status === 'unresolved' ? `<div class="mobile-card-actions"><button type="button" class="secondary-button" data-action="resolve-complaint" data-id="${c.id}">Resolve</button></div>` : ''}
    </article>
  `).join("");
  container.querySelectorAll("[data-action='resolve-complaint']").forEach(btn => {
    btn.addEventListener("click", () => resolveComplaint(btn.dataset.id));
  });
}

async function resolveComplaint(complaintId) {
  if (!confirm("Mark this complaint as resolved?")) return;
  try {
    await request(`/api/v1/admin/analytics/complaints/${complaintId}/resolve`, { method: "POST" });
    await loadComplaints();
  } catch (error) {
    setText("complaintStatus", error.message);
  }
}
