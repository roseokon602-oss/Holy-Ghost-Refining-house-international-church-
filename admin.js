const loginPanel = document.querySelector("#login-panel");
const dashboard = document.querySelector("#dashboard");
const loginForm = document.querySelector("#login-form");
const loginStatus = document.querySelector("#login-status");
const contentForm = document.querySelector("#content-form");
const formError = document.querySelector("#form-error");
const itemList = document.querySelector("#item-list");
const emptyState = document.querySelector("#empty-state");
const filter = document.querySelector("#type-filter");
const statsGrid = document.querySelector("#stats-grid");
let items = [];

async function request(url, options = {}) {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "The request could not be completed.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function showLogin(message = "") {
  loginPanel.hidden = false;
  dashboard.hidden = true;
  loginStatus.textContent = message;
}

function showDashboard() {
  loginPanel.hidden = true;
  dashboard.hidden = false;
}

function updateStats() {
  const types = ["ministry", "event", "sermon", "blog", "testimony", "gallery", "flyer"];
  const published = items.filter((item) => item.status === "published").length;
  statsGrid.replaceChildren();
  for (const [label, value] of [
    ["Total content", items.length],
    ["Published", published],
    ["Drafts", items.length - published],
    ["Pending testimonies", items.filter((item) => item.type === "testimony" && item.status === "draft").length],
  ]) {
    const card = document.createElement("div");
    card.className = "stat-card";
    const name = document.createElement("span");
    name.textContent = label;
    const number = document.createElement("strong");
    number.textContent = String(value);
    card.append(name, number);
    statsGrid.append(card);
  }
}

function renderItems() {
  const visible = filter.value ? items.filter((item) => item.type === filter.value) : items;
  itemList.replaceChildren();
  emptyState.hidden = visible.length > 0;
  for (const item of visible) {
    const card = document.createElement("article");
    card.className = "content-item";
    const info = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = item.title;
    const meta = document.createElement("div");
    meta.className = "item-meta";
    meta.textContent = [item.type, item.category, item.file ? item.file.mime === "application/pdf" ? "PDF" : "Image" : "", item.sample ? "Illustrative sample" : ""].filter(Boolean).join(" · ");
    info.append(title, meta);

    const status = document.createElement("span");
    status.className = `status-pill ${item.status}`;
    status.textContent = item.status;

    const actions = document.createElement("div");
    actions.className = "item-actions";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => editItem(item));
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = item.status === "published" ? "Unpublish" : "Publish";
    toggle.addEventListener("click", () => saveItem({ ...item, status: item.status === "published" ? "draft" : "published" }));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-button";
    remove.textContent = "Delete";
    remove.addEventListener("click", () => deleteItem(item));
    actions.append(edit, toggle, remove);
    card.append(info, status, actions);
    itemList.append(card);
  }
  updateStats();
}

async function loadItems() {
  try {
    const data = await request("/api/admin/items");
    items = data.items;
    renderItems();
    showDashboard();
  } catch (error) {
    if (error.status === 401) showLogin();
    else showLogin(error.message);
  }
}

function editItem(item) {
  for (const [key, value] of Object.entries(item)) {
    const field = contentForm.elements.namedItem(key);
    if (field && typeof value === "string") field.value = value;
  }
  contentForm.elements.namedItem("id").value = item.id;
  contentForm.elements.namedItem("type").value = item.type;
  contentForm.elements.namedItem("status").value = item.status;
  formError.textContent = item.file ? `Current file attached: ${item.file.mime}. Select a file only to replace it.` : "";
  document.querySelector("#editor-heading").textContent = "Edit content";
  contentForm.scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetForm() {
  contentForm.reset();
  contentForm.elements.namedItem("id").value = "";
  contentForm.elements.namedItem("type").value = "blog";
  contentForm.elements.namedItem("status").value = "draft";
  formError.textContent = "";
  document.querySelector("#editor-heading").textContent = "Content item";
}

function fileAsDataUri(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(new Error("Could not read the selected file.")));
    reader.readAsDataURL(file);
  });
}

async function saveItem(item) {
  try {
    await request("/api/admin/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    await loadItems();
    resetForm();
  } catch (error) {
    formError.textContent = error.message;
  }
}

async function deleteItem(item) {
  if (!window.confirm(`Delete “${item.title}” and its uploaded file?`)) return;
  try {
    await request(`/api/admin/items/${encodeURIComponent(item.id)}`, { method: "DELETE" });
    items = items.filter((row) => row.id !== item.id);
    renderItems();
  } catch (error) {
    formError.textContent = error.message;
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginStatus.textContent = "";
  const password = new FormData(loginForm).get("password");
  try {
    await request("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    loginForm.reset();
    await loadItems();
  } catch (error) {
    loginStatus.textContent = error.message;
  }
});

contentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  formError.textContent = "";
  const fields = new FormData(contentForm);
  const item = Object.fromEntries([...fields.entries()].filter(([key, value]) => key !== "file" && typeof value === "string"));
  const file = fields.get("file");
  try {
    if (file instanceof File && file.size > 0) {
      if (file.size > 8 * 1024 * 1024) throw new Error("Choose a file smaller than 8 MB.");
      item.fileData = await fileAsDataUri(file);
    }
    await saveItem(item);
  } catch (error) {
    formError.textContent = error.message;
  }
});

document.querySelector("#new-item").addEventListener("click", resetForm);
document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST" });
    items = [];
    showLogin("You have signed out.");
  } catch (error) {
    showLogin(error.message);
  }
});
filter.addEventListener("change", renderItems);

request("/api/admin/session")
  .then((data) => data.authenticated ? loadItems() : showLogin())
  .catch((error) => showLogin(error.message));
