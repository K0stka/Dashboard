"use strict";

const search = document.querySelector("#search");
const manage = document.querySelector("#manage");
const editor = document.querySelector("#editor");
const dialog = new A11yDialog(editor);
const background = document.querySelectorAll(".top, #launcher");
const editStatus = document.querySelector("#edit-status");
const closeEditor = document.querySelector("#close-editor");
const toolbar = document.querySelector("#edit-toolbar");
const settingsPanel = document.querySelector("#service-settings");
const errorNotice = document.querySelector("#error");
const state = document.querySelector("#state");
const list = document.querySelector("#services");

let services = [];
let selectedId;
let editing = false;
let loaded = false;
let busy = false;

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) {
    throw new Error(typeof data?.error === "string" ? data.error : "The server could not complete the request.");
  }
  return data;
}

function showError(message = "") {
  errorNotice.hidden = !message;
  errorNotice.textContent = message;
}

function setBusy(value) {
  busy = value;
  search.readOnly = value;
  manage.disabled = value;
  closeEditor.disabled = value;
  list.setAttribute("aria-busy", String(value));
}

function defaultServiceName(service) {
  return (service.name || String(service.id))
    .replace(/-+/g, " ")
    .trim()
    .replace(/(^|\s)(\p{L})/gu, (_, space, letter) => space + letter.toUpperCase());
}

function serviceName(service) {
  return service.customName || defaultServiceName(service);
}

function field(label, value, placeholder) {
  const wrapper = element("label", "field", label);
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.placeholder = placeholder;
  wrapper.append(input);
  return { wrapper, input };
}

function settings(service) {
  const form = element("form", "settings");
  const defaultName = defaultServiceName(service);
  const defaultUrl = service.url || "";
  const name = field("Display name", serviceName(service), defaultName);
  const url = field("Launch link", service.customUrl || defaultUrl, defaultUrl || "Enter a URL");
  url.input.inputMode = "url";
  url.input.autocapitalize = "none";
  url.input.spellcheck = false;
  if (service.portUrls?.length > 1) {
    const suggestions = document.createElement("datalist");
    suggestions.id = `ports-${encodeURIComponent(service.id)}`;
    url.input.setAttribute("list", suggestions.id);
    for (const candidate of service.portUrls) {
      const option = document.createElement("option");
      option.value = candidate;
      suggestions.append(option);
    }
    url.wrapper.append(suggestions);
  }

  const actions = element("div", "actions");
  const save = element("button", "save", "Save changes");
  save.type = "submit";
  save.setAttribute("aria-label", `Save changes for ${serviceName(service)}`);
  const feedback = element("span", "feedback");
  feedback.setAttribute("role", "status");
  actions.append(save);
  const reset = element("button", "quiet", "Use defaults");
  reset.type = "button";
  reset.addEventListener("click", () => {
    name.input.value = defaultName;
    url.input.value = defaultUrl;
    url.input.removeAttribute("aria-invalid");
    feedback.textContent = "";
    name.input.focus();
  });
  actions.insertBefore(reset, save);
  form.append(name.wrapper, url.wrapper, actions, feedback);

  function readValues() {
    const nameValue = name.input.value.trim();
    const urlValue = url.input.value.trim();
    return {
      name: nameValue === defaultName ? "" : nameValue,
      url: urlValue === defaultUrl ? "" : urlValue,
      visible: service.visible !== false,
    };
  }

  form.addEventListener("input", () => {
    url.input.removeAttribute("aria-invalid");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) {
      feedback.textContent = "Please wait for the current request to finish.";
      return;
    }
    const preference = readValues();
    if (preference.url && !safeUrl(preference.url)) {
      feedback.dataset.error = "true";
      feedback.textContent = "Enter a full HTTP or HTTPS URL, or clear the field to restore the default.";
      url.input.setAttribute("aria-invalid", "true");
      url.input.focus();
      return;
    }
    url.input.removeAttribute("aria-invalid");
    feedback.dataset.error = "false";
    feedback.textContent = "Saving…";
    setBusy(true);
    name.input.readOnly = true;
    url.input.readOnly = true;
    save.disabled = true;
    reset.disabled = true;
    let saved = false;
    try {
      await savePreferences(service, preference);
      saved = true;
    } catch (error) {
      feedback.dataset.error = "true";
      feedback.textContent = `Could not save changes. ${error.message}`;
    } finally {
      name.input.readOnly = false;
      url.input.readOnly = false;
      save.disabled = false;
      reset.disabled = false;
      setBusy(false);
    }
    if (saved) {
      closeSettings();
      editStatus.textContent = "Changes saved.";
    }
  });

  return form;
}

const logos = new Map([
  ["backrest", "backrest"], ["dashy", "dashy"], ["databasus", "databasus"],
  ["jellyfin", "jellyfin"], ["komodo-core", "komodo"], ["komodo", "komodo"],
  ["mysql", "mysql"], ["phpmyadmin", "phpmyadmin"], ["speedtest-tracker", "speedtest-tracker"],
  ["speedtest", "speedtest-tracker"], ["umami", "umami"], ["uptime-kuma", "uptime-kuma"],
]);
logos.set("immich", "immich");

const iconColors = ["teal", "plum", "blue", "rust", "rose", "olive", "slate", "violet"];

function defaultIconColor(service) {
  return [...service.id].reduce((hash, letter) => (hash * 31 + letter.codePointAt(0)) >>> 0, 0) % 4;
}

function iconFor(service) {
  const icon = element("span", "icon");
  icon.setAttribute("aria-hidden", "true");
  const source = [service.image, service.name].filter(Boolean).join(" ").toLowerCase();
  const logo = [...logos].find(([name]) => new RegExp(`(?:^|[^a-z0-9])${name}(?:$|[^a-z0-9])`).test(source))?.[1];
  if (service.iconColor != null) icon.classList.add(iconColors[service.iconColor]);
  function fallback() {
    icon.classList.add(iconColors[service.iconColor ?? defaultIconColor(service)]);
    icon.textContent = Array.from(serviceName(service).trim())[0]?.toUpperCase() || "?";
  }
  if (logo) {
    const image = document.createElement("img");
    image.alt = "";
    image.loading = "lazy";
    image.addEventListener("error", fallback, { once: true });
    image.src = "/assets/apps/" + logo + ".png";
    icon.append(image);
  } else fallback();
  return icon;
}

async function savePreferences(service, preference) {
  const result = await request("/api/preferences", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: service.id, ...preference }),
  });
  if (result.ok !== true) throw new Error("The server did not confirm the save.");
  service.customName = preference.name;
  service.customUrl = preference.url;
  service.visible = preference.visible;
  if (preference.iconColor !== undefined) service.iconColor = preference.iconColor;
}

async function rerollColor(service, button) {
  if (busy) return;
  const current = service.iconColor ?? defaultIconColor(service);
  const candidate = Math.floor(Math.random() * (iconColors.length - 1));
  const iconColor = candidate >= current ? candidate + 1 : candidate;
  setBusy(true);
  showError();
  try {
    await savePreferences(service, { name: service.customName || "", url: service.customUrl || "",
      visible: service.visible !== false, iconColor });
    button.replaceChildren(iconFor(service));
    editStatus.textContent = serviceName(service) + " icon color changed.";
  } catch (error) {
    showError(`Could not change icon color. ${error.message}`);
  } finally {
    setBusy(false);
  }
}

function applyVisibility(tile, badge, shown) {
  tile.dataset.shown = String(shown);
  tile.setAttribute("aria-pressed", String(shown));
  badge.classList.toggle("off", !shown);
}

async function toggleVisibility(service, tile, badge) {
  if (busy) return;
  const shown = service.visible === false;
  setBusy(true);
  showError();
  applyVisibility(tile, badge, shown);
  try {
    await savePreferences(service, { name: service.customName || "", url: service.customUrl || "", visible: shown });
    editStatus.textContent = serviceName(service) + (shown ? " shown." : " hidden.");
  } catch (error) {
    applyVisibility(tile, badge, !shown);
    showError(`Could not change visibility. ${error.message}`);
  } finally {
    setBusy(false);
  }
}

function render() {
  const query = search.value.trim().toLowerCase();
  const matches = services.filter(service => editing
    ? Boolean(service.url) && [serviceName(service), service.name, service.server].some(value => value?.toLowerCase().includes(query))
    : service.visible !== false);
  const names = new Map();
  for (const service of matches) {
    const name = serviceName(service).toLowerCase();
    names.set(name, (names.get(name) || 0) + 1);
  }
  state.hidden = matches.length > 0;
  state.textContent = !loaded ? busy ? "Loading services…" : "Service list unavailable."
    : editing ? (query ? "No services match your search." : "No services have a published launch port.")
      : "No visible services. Use Edit to add some.";
  const fragment = document.createDocumentFragment();
  for (const service of matches) {
    const item = document.createElement("li");
    const name = serviceName(service);
    const url = safeUrl(service.customUrl || service.url);
    const tile = element(editing ? "button" : url ? "a" : "div", "tile");
    if (editing) {
      const shown = service.visible !== false;
      tile.type = "button";
      tile.title = name;
      tile.setAttribute("aria-label", `Show ${name} on dashboard`);
      const badge = element("span", "eye badge");
      badge.setAttribute("aria-hidden", "true");
      applyVisibility(tile, badge, shown);
      tile.append(badge);
      tile.addEventListener("click", () => toggleVisibility(service, tile, badge));

      item.className = "editable";
      const color = element("button", "tile-color");
      color.type = "button";
      color.title = "Randomize icon color";
      color.setAttribute("aria-label", `Randomize icon color for ${name}`);
      color.append(iconFor(service));
      color.addEventListener("click", () => rerollColor(service, color));
      item.append(color);
      tile.append(element("span", "icon-space"));
      const pencil = element("button", "tile-pencil");
      pencil.type = "button";
      pencil.dataset.service = service.id;
      pencil.title = "Edit " + name;
      pencil.setAttribute("aria-label", "Edit " + name);
      pencil.append(element("span", "pencil"));
      pencil.addEventListener("click", event => openSettings(service, event));
      item.append(pencil);
    } else if (url) {
      tile.href = url.href;
      tile.target = "_blank";
      tile.rel = "noopener noreferrer";
    }
    if (!editing) tile.append(iconFor(service));
    tile.append(element("span", "name", name));
    if (editing && service.server) tile.append(element("small", "", service.server));
    else if (!url) tile.append(element("small", "", "No link"));
    else if (names.get(name.toLowerCase()) > 1 && service.server) tile.append(element("small", "", service.server));
    item.prepend(tile);
    fragment.append(item);
  }
  list.replaceChildren(fragment);
}

function openSettings(service, event) {
  if (busy) return;
  selectedId = service.id;
  const title = element("div", "settings-title");
  const identity = element("div", "settings-identity");
  identity.append(element("h3", "", serviceName(service)),
    element("p", "settings-meta", [service.server, service.customName ? service.name : ""].filter(Boolean).join(" · ")));
  title.append(iconFor(service), identity);
  settingsPanel.replaceChildren(title, settings(service));
  dialog.show(event);
  for (const section of background) section.inert = true;
  document.documentElement.classList.add("editor-open");
}

function closeSettings() {
  dialog.hide();
  render();
  const pencil = [...list.querySelectorAll(".tile-pencil")].find(button => button.dataset.service === selectedId);
  (pencil || manage).focus();
}
async function loadServices() {
  const data = await request("/api/services", { cache: "no-store" });
  if (!Array.isArray(data.services)) throw new Error("The server returned an invalid service list.");
  services = data.services;
  loaded = true;
}

async function update() {
  if (busy || editing) return;
  setBusy(true);
  try {
    await loadServices();
    showError();
  } catch (error) {
    showError(error.message);
  } finally {
    setBusy(false);
    render();
  }
}

manage.addEventListener("click", () => {
  editing = !editing;
  toolbar.hidden = !editing;
  manage.setAttribute("aria-pressed", String(editing));
  manage.setAttribute("aria-label", editing ? "Finish editing" : "Edit services");
  manage.title = editing ? "Finish editing" : "Edit services";
  manage.replaceChildren(editing ? "Done" : element("span", "pencil"));
  search.value = "";
  render();
});
dialog.on("hide", event => {
  if (busy) {
    event.preventDefault();
    return;
  }
  for (const section of background) section.inert = false;
  document.documentElement.classList.remove("editor-open");
});
search.addEventListener("input", render);
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
setInterval(() => { if (!document.hidden) update(); }, 60000);
update();
