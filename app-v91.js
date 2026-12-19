const STORAGE_KEY = "term-deposit-dashboard-v1";
const SURPLUS_STORAGE_KEY = "term-deposit-surplus-v1";
const FX_HEDGE_STORAGE_KEY = "term-deposit-fx-hedge-v1";
const OWNERS_STORAGE_KEY = "term-deposit-owners-v1";
const OWNER_SETTINGS_KEY = "term-deposit-owner-settings-v1";
const FX_LEDGER_STORAGE_KEY = "term-deposit-fx-ledger-v1";
const SAVINGS_LEDGER_STORAGE_KEY = "term-deposit-savings-ledger-v1";
const DEFAULT_OWNER_ID = "self";
let owners = loadOwners();
let selectedOwnerId = localStorage.getItem("term-deposit-selected-owner-v1") || "all";
if (selectedOwnerId !== "all" && !owners.some(owner => owner.id === selectedOwnerId)) selectedOwnerId = "all";
let ownerSettings = loadOwnerSettings();
let fxLedger = loadFxLedger();
let fxYear = Math.max(2026, new Date().getFullYear());
let savingsLedger = loadSavingsLedger();
let savingsYear = Math.max(2026, new Date().getFullYear());
const SURPLUS_TAX_RATE = 20.315;
const SUPPORTED_FOREIGN_CURRENCY = "USD";
const PROFIT_SERIES = [
  { key: "interest", label: "After-Tax Interest", color: "#2f6fed" },
  { key: "depositRealized", label: "Realized Deposit FX P&L", color: "#079455" },
  { key: "depositUnrealized", label: "Unrealized Deposit FX P&L", color: "#8750c7" },
  { key: "fxRealized", label: "Realized FX P&L", color: "#d97706" },
  { key: "fxUnrealized", label: "Unrealized FX P&L", color: "#d34272" },
];
let profitYear = Number(localStorage.getItem("term-deposit-profit-year-v1")) || new Date().getFullYear();
if (!Number.isInteger(profitYear) || profitYear < 1000 || profitYear > 9999) profitYear = new Date().getFullYear();
let profitMonth = 0;
let depositHistoryYear = new Date().getFullYear();
let depositHistoryMonth = new Date().getMonth() + 1;
let historySelectedDate = "";
const historySelectionBindings = new Map();
let profitChartModel = null;
let profitDetailDate = null;
const YIELD_CURRENCY_STORAGE_KEY = "term-deposit-yield-currency-v1";
let yieldCurrency = localStorage.getItem(YIELD_CURRENCY_STORAGE_KEY) || "all";
if (!["JPY", "USD", "all"].includes(yieldCurrency)) yieldCurrency = "all";
const PROFIT_SELECTION_KEY = "term-deposit-profit-selection-v1";
let selectedProfitKeys = loadProfitSelection();
const APP_VIEWS = new Set(["dashboard", "details", "active", "matured", "data", "fx", "savings"]);
let currentView = viewFromHash();
const state = {
  deposits: loadDeposits(),
  surplusFunds: scopedSettings("surplusFunds"),
  fxHedge: scopedSettings("fxHedge"),
};

const els = {
  dialog: document.querySelector("#depositDialog"),
  form: document.querySelector("#depositForm"),
  dialogTitle: document.querySelector("#dialogTitle"),
  add: document.querySelector("#addDepositButton"),
  close: document.querySelector("#closeDialogButton"),
  cancel: document.querySelector("#cancelButton"),
  list: document.querySelector("#depositList"),
  empty: document.querySelector("#emptyMessage"),
  template: document.querySelector("#depositCardTemplate"),
  chart: document.querySelector("#interestChart"),
  profitChart: document.querySelector("#profitChart"),
  yieldChart: document.querySelector("#yieldChart"),
  dailyInterestCurrency: document.querySelector("#dailyInterestCurrency"),
  manualUsdRate: document.querySelector("#manualUsdRate"),
  applyFxRate: document.querySelector("#applyFxRateButton"),
  fxSettledProfit: document.querySelector("#fxSettledProfit"),
  fxUnsettledProfit: document.querySelector("#fxUnsettledProfit"),
  surplusAmount: document.querySelector("#surplusAmount"),
  surplusAnnualRate: document.querySelector("#surplusAnnualRate"),
  surplusDailyInterest: document.querySelector("#surplusDailyInterest"),
  surplusDailyInterestNet: document.querySelector("#surplusDailyInterestNet"),
  clearSurplus: document.querySelector("#clearSurplusButton"),
  export: document.querySelector("#exportButton"),
  importInput: document.querySelector("#importInput"),
  dashboardView: document.querySelector("#dashboardView"),
  depositsView: document.querySelector("#depositsView"),
  dataView: document.querySelector("#dataView"),
  depositViewTitle: document.querySelector("#depositViewTitle"),
  activeNavCount: document.querySelector("#activeNavCount"),
  maturedNavCount: document.querySelector("#maturedNavCount"),
  viewLinks: [...document.querySelectorAll("[data-view-link]")],
};

function loadFxLedger() {
  try {
    const saved = JSON.parse(localStorage.getItem(FX_LEDGER_STORAGE_KEY));
    if (saved?.version === 1 && Array.isArray(saved.companies) && saved.byOwner && typeof saved.byOwner === "object") return saved;
  } catch (e) {}
  const byOwner = {};
  owners.forEach(owner => {
    const previous = ownerSettings[owner.id]?.fxHedge;
    byOwner[owner.id] = {
      realized: {},
      legacyRealized: Number(previous?.settledProfit) || 0,
      unrealized: Number(previous?.unsettledProfit) || 0,
      updatedAt: "",
    };
  });
  return { version: 1, companies: [], byOwner };
}

function fxOwnerData(ownerId, create = false) {
  if (create && !fxLedger.byOwner[ownerId]) {
    fxLedger.byOwner[ownerId] = { realized: {}, legacyRealized: 0, unrealized: 0, updatedAt: "" };
  }
  return fxLedger.byOwner[ownerId] || { realized: {}, legacyRealized: 0, unrealized: 0, updatedAt: "" };
}

function fxHedgeRatio(date = new Date()) {
  const depositPrincipal = foreignDeposits(date).reduce((sum, deposit) => sum + Number(deposit.principal), 0);
  const fxPrincipal = fxScopeOwners().reduce((sum, owner) => sum + (Number(fxOwnerData(owner.id).principalUsd) || 0), 0);
  return { depositPrincipal, fxPrincipal, ratio: depositPrincipal > 0 ? fxPrincipal / depositPrincipal * 100 : null };
}

function renderFxHedgeRatio() {
  const result = fxHedgeRatio();
  document.querySelector("#fxHedgeRatio").textContent = result.ratio === null ? "—" : `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(result.ratio)}%`;
  const pie = document.querySelector("#hedgeRatioPie");
  const legend = document.querySelector("#hedgeRatioLegend");
  const note = document.querySelector("#hedgeRatioNote");
  const hasDeposits = result.ratio !== null;
  pie.hidden = !hasDeposits;
  legend.hidden = !hasDeposits;
  pie.style.setProperty("--hedged-share", Math.max(0, Math.min(100, result.ratio ?? 0)) + "%");
  note.textContent = !hasDeposits ? "No active USD deposits." :
    result.ratio > 100 ? "Overhedged: the FX position exceeds USD deposit principal." : "";
  note.hidden = !note.textContent;
  document.querySelector("#hedgeDepositPrincipal").textContent = `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(result.depositPrincipal)} USD`;
}

function fxScopeOwners() {
  return selectedOwnerId === "all" ? owners : owners.filter(owner => owner.id === selectedOwnerId);
}

function fxCellValue(month, companyId) {
  return fxScopeOwners().reduce((sum, owner) => sum + (Number(fxOwnerData(owner.id).realized[month]?.[companyId]) || 0), 0);
}

function fxLegacyTotal() {
  return fxScopeOwners().reduce((sum, owner) => sum + (Number(fxOwnerData(owner.id).legacyRealized) || 0), 0);
}

function fxLedgerSummary() {
  return fxScopeOwners().reduce((total, owner) => {
    const data = fxOwnerData(owner.id);
    total.settledProfit += Number(data.legacyRealized) || 0;
    Object.entries(data.realized).forEach(([month, values]) => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 2026) return;
      total.settledProfit += Object.values(values).reduce((sum, value) => sum + (Number(value) || 0), 0);
    });
    total.unsettledProfit += Number(data.unrealized) || 0;
    return total;
  }, { settledProfit: 0, unsettledProfit: 0 });
}

function saveFxLedger() {
  localStorage.setItem(FX_LEDGER_STORAGE_KEY, JSON.stringify(fxLedger));
}

// Some mobile decimal keyboards omit the minus key.
function withFxSignToggle(input) {
  const group = document.createElement("div");
  group.className = "fx-signed-input";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "secondary-button";
  toggle.textContent = "±";
  toggle.setAttribute("aria-label", "Toggle positive or negative");
  toggle.addEventListener("pointerdown", event => {
    if (document.activeElement === input) event.preventDefault();
  });
  toggle.addEventListener("click", () => {
    if (input.disabled || input.readOnly) return;
    const value = input.value.trim().replace(/[−–]/g, "-");
    input.value = value.startsWith("-") ? value.slice(1) : "-" + value.replace(/^\+/, "");
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  input.before(group);
  group.append(input, toggle);
  return group;
}

function parseFxAmount(value) {
  const normalized = value.normalize("NFKC").replace(/[−–]/g, "-").replace(/,/g, "").trim();
  if (!normalized) return 0;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount : null;
}

function storeFxCell(month, companyId, value) {
  if (selectedOwnerId === "all" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 2026 || !fxLedger.companies.some(company => company.id === companyId) || !Number.isFinite(value)) return false;
  const data = fxOwnerData(selectedOwnerId, true);
  if (!data.realized[month]) data.realized[month] = {};
  data.realized[month][companyId] = value;
  saveFxLedger();
  return true;
}

function refreshFxTotals() {
  let yearTotal = 0;
  for (let month = 1; month <= 12; month++) {
    const key = `${fxYear}-${String(month).padStart(2, "0")}`;
    const total = fxLedger.companies.reduce((sum, company) => sum + fxCellValue(key, company.id), 0);
    yearTotal += total;
    document.querySelector(`#fxMonthTotal-${month}`).textContent = formatYen(total);
  }
  fxLedger.companies.forEach((company, index) => {
    let total = 0;
    for (let month = 1; month <= 12; month++) total += fxCellValue(`${fxYear}-${String(month).padStart(2, "0")}`, company.id);
    document.querySelector(`#fxCompanyTotal-${index}`).textContent = formatYen(total);
  });
  document.querySelector("#fxYearTotal").textContent = formatYen(yearTotal);
  const summary = fxLedgerSummary();
  document.querySelector("#fxRegisteredRealized").textContent = formatYen(summary.settledProfit);
  document.querySelector("#fxCurrentUnrealized").textContent = formatYen(summary.unsettledProfit);
  document.querySelector("#fxRegisteredTotal").textContent = formatYen(summary.settledProfit + summary.unsettledProfit);
}

function updateFxOverview() {
  state.fxHedge = fxLedgerSummary();
  refreshFxTotals();
  renderSummary();
  renderProfitChart();
}

function setFxSaveStatus(message, error = false, statusId = "fxSaveStatus") {
  const status = document.querySelector(`#${statusId}`);
  status.textContent = message;
  status.classList.toggle("negative", error);
}

function handleFxAmountInput(input, saveValue) {
  const statusId = input === els.fxUnsettledProfit ? "fxUnrealizedSaveStatus" : "fxSaveStatus";
  const amount = parseFxAmount(input.value);
  input.setAttribute("aria-invalid", amount === null ? "true" : "false");
  if (amount === null) {
    setFxSaveStatus("Enter a valid number. Incomplete or invalid values are not saved.", true, statusId);
    return;
  }
  saveValue(amount);
  updateFxOverview();
  setFxSaveStatus("Saved on this device.", false, statusId);
}

function renderFxLedger() {
  renderMarginSimulator();
  const aggregate = selectedOwnerId === "all";
  const yearSelect = document.querySelector("#fxYear");
  const storedYears = Object.values(fxLedger.byOwner).flatMap(data => Object.keys(data.realized).map(key => Number(key.slice(0, 4)))).filter(year => Number.isInteger(year) && year >= 2026 && year <= 9999);
  const maxYear = Math.max(2026, new Date().getFullYear(), fxYear, ...storedYears);
  yearSelect.replaceChildren(...Array.from({ length: maxYear - 2026 + 2 }, (_, index) => new Option(`${2026 + index}`, String(2026 + index))));
  yearSelect.value = String(fxYear);
  document.querySelector("#fxEditingScope").textContent = aggregate ? "All Owners (Read-Only)" : `Enter P&L for ${ownerName(selectedOwnerId)}. Changes are saved automatically.`;
  document.querySelector("#addFxCompanyButton").disabled = aggregate;
  document.querySelector("#fxCompanyEmpty").hidden = fxLedger.companies.length > 0;
  const head = document.querySelector("#fxLedgerHead");
  const body = document.querySelector("#fxLedgerBody");
  const foot = document.querySelector("#fxLedgerFoot");
  head.replaceChildren(); body.replaceChildren(); foot.replaceChildren();
  const header = document.createElement("tr");
  const monthHeading = document.createElement("th"); monthHeading.scope = "col"; monthHeading.textContent = "Year / Month"; header.appendChild(monthHeading);
  fxLedger.companies.forEach(company => {
    const th = document.createElement("th"); th.scope = "col";
    const name = document.createElement("span"); name.textContent = company.name; th.appendChild(name);
    if (!aggregate) {
      const actions = document.createElement("div"); actions.className = "fx-company-actions";
      const rename = document.createElement("button"); rename.type = "button"; rename.textContent = "Rename"; rename.className = "secondary-button";
      rename.setAttribute("aria-label", `Rename ${company.name}`);
      rename.addEventListener("click", () => renameFxCompany(company));
      const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Delete"; remove.className = "danger-button";
      remove.setAttribute("aria-label", `Delete ${company.name}`);
      remove.addEventListener("click", () => removeFxCompany(company));
      actions.append(rename, remove); th.appendChild(actions);
    }
    header.appendChild(th);
  });
  const totalHeading = document.createElement("th"); totalHeading.scope = "col"; totalHeading.textContent = "Monthly Total"; header.appendChild(totalHeading); head.appendChild(header);
  for (let month = 1; month <= 12; month++) {
    const key = `${fxYear}-${String(month).padStart(2, "0")}`;
    const row = document.createElement("tr");
    const label = document.createElement("th"); label.scope = "row"; label.textContent = `${fxYear}-${String(month).padStart(2, "0")}`; row.appendChild(label);
    fxLedger.companies.forEach(company => {
      const td = document.createElement("td");
      if (aggregate) {
        td.textContent = formatYen(fxCellValue(key, company.id));
      } else {
        const input = document.createElement("input"); input.type = "text"; input.inputMode = "decimal"; input.spellcheck = false; input.autocapitalize = "off";
        input.value = fxOwnerData(selectedOwnerId).realized[key]?.[company.id] ?? "";
        input.placeholder = "0";
        input.setAttribute("aria-label", `${fxYear}-${String(month).padStart(2, "0")} ${company.name}: realized P&L (JPY)`);
        input.addEventListener("input", () => handleFxAmountInput(input, value => storeFxCell(key, company.id, value)));
        td.appendChild(input);
        withFxSignToggle(input);
      }
      row.appendChild(td);
    });
    const total = document.createElement("td"); total.id = `fxMonthTotal-${month}`; row.appendChild(total); body.appendChild(row);
  }
  const footer = document.createElement("tr");
  const label = document.createElement("th"); label.scope = "row"; label.textContent = "Annual Total"; footer.appendChild(label);
  fxLedger.companies.forEach((company, index) => { const td = document.createElement("td"); td.id = `fxCompanyTotal-${index}`; footer.appendChild(td); });
  const total = document.createElement("td"); total.id = "fxYearTotal"; footer.appendChild(total); foot.appendChild(footer);
  els.fxSettledProfit.value = fxLegacyTotal() || "";
  els.fxUnsettledProfit.value = fxLedgerSummary().unsettledProfit || "";
  const principalInput = document.querySelector("#fxPrincipalUsd");
  principalInput.value = fxHedgeRatio().fxPrincipal || "";
  principalInput.disabled = aggregate;
  principalInput.removeAttribute("aria-invalid");
  document.querySelector("#fxPrincipalSaveStatus").textContent = aggregate ? "All Owners is read-only. Select an owner to edit." : "";
  document.querySelector("#fxLegacyPanel").hidden = fxLegacyTotal() === 0;
  const updates = fxScopeOwners().map(owner => fxOwnerData(owner.id).updatedAt).filter(Boolean).sort();
  document.querySelector("#fxUnrealizedUpdatedAt").textContent = updates.length ? `Last updated: ${new Date(updates[updates.length - 1]).toLocaleString("en-US")}` : "";
  setFxSaveStatus(aggregate ? "Showing All Owners" : "Auto-saved");
  setFxSaveStatus(aggregate ? "Showing All Owners" : "Entries are saved automatically on this device.", false, "fxUnrealizedSaveStatus");
  refreshFxTotals();
}

function addFxCompany() {
  if (selectedOwnerId === "all") return;
  const name = prompt("Enter an FX broker name. The broker list is shared across owners.")?.trim();
  if (!name) return;
  if (fxLedger.companies.some(company => company.name === name)) return alert("An FX broker with that name already exists.");
  fxLedger.companies.push({ id: crypto.randomUUID(), name });
  saveFxLedger(); renderFxLedger();
}

function renameFxCompany(company) {
  if (selectedOwnerId === "all") return;
  const name = prompt("Rename this FX broker for all owners.", company.name)?.trim();
  if (!name) return;
  if (fxLedger.companies.some(other => other.id !== company.id && other.name === name)) return alert("An FX broker with that name already exists.");
  company.name = name; saveFxLedger(); renderFxLedger();
}

function removeFxCompany(company) {
  if (selectedOwnerId === "all") return;
  const hasValues = Object.values(fxLedger.byOwner).some(data => Object.values(data.realized).some(values => Number(values[company.id]) !== 0 && values[company.id] != null));
  if (hasValues) return alert("A broker with recorded P&L cannot be deleted. Clear its amounts for all owners and years first.");
  if (!confirm(`Remove ${company.name} from the broker list?`)) return;
  Object.values(fxLedger.byOwner).forEach(data => Object.values(data.realized).forEach(values => delete values[company.id]));
  fxLedger.companies = fxLedger.companies.filter(other => other.id !== company.id);
  saveFxLedger(); renderFxLedger();
}

const MARGIN_SIMULATOR_FIELDS = ["positionUsd", "equityYen", "currentRate", "shockRate", "marginPercent", "closeoutPercent"];

function simulateShortMargin(values) {
  const { positionUsd: quantity, equityYen: equity, currentRate: current, shockRate: shock, marginPercent = 4, closeoutPercent = 100 } = values;
  if (![quantity, equity, current, shock, marginPercent, closeoutPercent].every(value => typeof value === "number" && Number.isFinite(value)) || quantity <= 0 || current <= 0 || shock <= 0 || marginPercent <= 0 || marginPercent > 100 || closeoutPercent <= 0) return null;
  const margin = marginPercent / 100;
  const required = quantity * current * margin, shockedRequired = quantity * shock * margin;
  const shockProfit = quantity * (current - shock), shockedEquity = equity + shockProfit;
  const thresholdRate = (equity + quantity * current) / (quantity * (1 + margin * closeoutPercent / 100));
  const result = { required, shockedRequired, shockProfit, shockedEquity,
    currentMaintenance: equity / required * 100, shockedMaintenance: shockedEquity / shockedRequired * 100,
    thresholdRate: thresholdRate > 0 ? thresholdRate : null,
    additionalFor200: Math.ceil(Math.max(0, shockedRequired * 2 - shockedEquity)) };
  return Object.values(result).every(value => value === null || Number.isFinite(value)) ? result : null;
}

function marginSimulatorInputValues() {
  return Object.fromEntries(MARGIN_SIMULATOR_FIELDS.map(key => {
    const input = document.querySelector(`#margin-${key}`), value = input.value.trim() ? parseFxAmount(input.value) : null;
    const invalid = input.value.trim() && (value === null || (key === "positionUsd" && value < 0) || (["currentRate", "shockRate", "marginPercent", "closeoutPercent"].includes(key) && value <= 0) || (key === "marginPercent" && value > 100));
    input.setAttribute("aria-invalid", invalid ? "true" : "false");
    return [key, invalid ? null : value];
  }));
}

function renderMarginSimulatorResults() {
  const values = marginSimulatorInputValues();
  const result = selectedOwnerId === "all" ? null : simulateShortMargin(values);
  const put = (id, value, format = formatWholeAmount) => {
    const el = document.querySelector("#" + id); el.textContent = value === null || value === undefined ? "—" : format(value);
    el.classList.toggle("negative", value !== null && value !== undefined && value < 0);
  };
  const percent = value => new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value) + "%";
  const rate = value => new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value) + " JPY";
  put("marginCurrentMaintenance", result?.currentMaintenance, percent); put("marginShockedMaintenance", result?.shockedMaintenance, percent);
  put("marginShockProfit", result?.shockProfit); put("marginShockedEquity", result?.shockedEquity);
  put("marginThresholdRate", result?.thresholdRate, rate); put("marginAdditional", result?.additionalFor200);
  document.querySelector("#marginThresholdLabel").textContent = `Rate at ${values.closeoutPercent || 100}% Margin Maintenance`;
  const maintenance = document.querySelector("#marginShockedMaintenance");
  maintenance.classList.toggle("margin-caution", !!result && result.shockedMaintenance >= 0 && result.shockedMaintenance < values.closeoutPercent);
  maintenance.classList.toggle("margin-positive", !!result && result.shockedMaintenance >= 200);
  const slider = document.querySelector("#marginShockSlider");
  const validRate = values.currentRate !== null && values.currentRate > 0;
  slider.disabled = selectedOwnerId === "all" || !validRate;
  slider.min = String(validRate ? Math.max(0.01, Math.floor(Math.min(values.currentRate - 25, values.shockRate || values.currentRate))) : 100);
  slider.max = String(validRate ? Math.ceil(Math.max(values.currentRate + 35, values.shockRate || values.currentRate)) : 200);
  slider.value = String(values.shockRate || values.currentRate || 150);
  document.querySelector("#marginSliderMin").textContent = slider.min + " JPY";
  document.querySelector("#marginSliderMax").textContent = slider.max + " JPY";
  const status = document.querySelector("#marginSimulationStatus");
  status.textContent = selectedOwnerId === "all" ? "Select an owner to simulate each account separately." : !result ? "Enter quantity, equity, current rate and scenario rate. Quantity must be greater than zero." : result.currentMaintenance <= values.closeoutPercent ? "Current margin maintenance is at or below the selected threshold." : "Scenario inputs are saved automatically on this device.";
  status.classList.toggle("negative", !!result && result.currentMaintenance <= values.closeoutPercent);
}

function renderMarginSimulator() {
  const aggregate = selectedOwnerId === "all";
  const saved = aggregate ? {} : fxOwnerData(selectedOwnerId).marginSimulator || {};
  const rates = [...new Set(foreignDeposits().map(deposit => Number(deposit.fxRate)).filter(rate => rate > 0))];
  const currentRate = saved.currentRate ?? (rates.length === 1 ? rates[0] : null);
  const values = { positionUsd: aggregate ? null : Number(fxOwnerData(selectedOwnerId).principalUsd) || 0,
    equityYen: null, currentRate, shockRate: currentRate, marginPercent: 4, closeoutPercent: 100, ...saved };
  MARGIN_SIMULATOR_FIELDS.forEach(key => {
    const input = document.querySelector(`#margin-${key}`); input.value = values[key] ?? ""; input.disabled = aggregate;
  });
  renderMarginSimulatorResults();
}

function saveMarginSimulatorInput() {
  if (selectedOwnerId === "all") return;
  const current = document.querySelector("#margin-currentRate"), shock = document.querySelector("#margin-shockRate");
  if (!shock.value.trim() && current.value.trim() && parseFxAmount(current.value) > 0) shock.value = current.value;
  const values = marginSimulatorInputValues();
  const saved = { ...(fxOwnerData(selectedOwnerId, true).marginSimulator || {}) };
  MARGIN_SIMULATOR_FIELDS.forEach(key => {
    const input = document.querySelector("#margin-" + key);
    if (input.getAttribute("aria-invalid") === "true") return;
    if (values[key] === null) delete saved[key]; else saved[key] = values[key];
  });
  fxOwnerData(selectedOwnerId, true).marginSimulator = saved;
  saveFxLedger(); renderMarginSimulatorResults();
}

function loadSavingsLedger() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVINGS_LEDGER_STORAGE_KEY));
    if (saved?.version === 1 && Array.isArray(saved.banks) && saved.byOwner && typeof saved.byOwner === "object") return saved;
  } catch (e) {}
  return { version: 1, banks: [], byOwner: {} };
}

function savingsOwnerData(ownerId, create = false) {
  if (create && !savingsLedger.byOwner[ownerId]) savingsLedger.byOwner[ownerId] = { interest: {} };
  return savingsLedger.byOwner[ownerId] || { interest: {} };
}

function savingsCellValue(month, bankId) {
  return fxScopeOwners().reduce((sum, owner) => sum + (Number(savingsOwnerData(owner.id).interest[month]?.[bankId]) || 0), 0);
}

function savingsMonthValue(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 2026) return 0;
  return fxScopeOwners().reduce((sum, owner) => sum + Object.values(savingsOwnerData(owner.id).interest[month] || {}).reduce((bankSum, value) => bankSum + (Number(value) || 0), 0), 0);
}

function savingsInterestOn(date) {
  const day = dateAtMidnight(date);
  const monthEnd = new Date(day.getFullYear(), day.getMonth() + 1, 0);
  if (day.getTime() !== monthEnd.getTime()) return 0;
  return savingsMonthValue(`${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}`);
}

function saveSavingsLedger() {
  localStorage.setItem(SAVINGS_LEDGER_STORAGE_KEY, JSON.stringify(savingsLedger));
}

function storeSavingsCell(month, bankId, value) {
  if (selectedOwnerId === "all" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 2026 || !savingsLedger.banks.some(bank => bank.id === bankId) || !Number.isFinite(value)) return false;
  const data = savingsOwnerData(selectedOwnerId, true);
  if (!data.interest[month]) data.interest[month] = {};
  data.interest[month][bankId] = value;
  saveSavingsLedger();
  return true;
}

function refreshSavingsTotals() {
  let total = 0;
  for (let month = 1; month <= 12; month++) {
    const value = savingsMonthValue(`${savingsYear}-${String(month).padStart(2, "0")}`);
    total += value;
    document.querySelector(`#savingsMonthTotal-${month}`).textContent = formatYen(value);
  }
  savingsLedger.banks.forEach((bank, index) => {
    let value = 0;
    for (let month = 1; month <= 12; month++) value += savingsCellValue(`${savingsYear}-${String(month).padStart(2, "0")}`, bank.id);
    document.querySelector(`#savingsBankTotal-${index}`).textContent = formatYen(value);
  });
  document.querySelector("#savingsYearTotal").textContent = formatYen(total);
  document.querySelector("#savingsRegisteredYear").textContent = formatYen(total);
  const months = new Set(fxScopeOwners().flatMap(owner => Object.keys(savingsOwnerData(owner.id).interest)));
  document.querySelector("#savingsRegisteredTotal").textContent = formatYen([...months].reduce((sum, month) => sum + savingsMonthValue(month), 0));
}

function setSavingsSaveStatus(message, error = false) {
  const status = document.querySelector("#savingsSaveStatus");
  status.textContent = message;
  status.classList.toggle("negative", error);
}

function handleSavingsInput(input, month, bankId) {
  const value = parseFxAmount(input.value);
  input.setAttribute("aria-invalid", value === null ? "true" : "false");
  if (value === null) {
    setSavingsSaveStatus("Enter a valid number. Incomplete or invalid values are not saved.", true);
    return;
  }
  if (!storeSavingsCell(month, bankId, value)) return;
  refreshSavingsTotals();
  renderSummary(); renderProfitChart(); renderChart();
  setSavingsSaveStatus("Saved on this device.");
}

function renderSavingsLedger() {
  const aggregate = selectedOwnerId === "all";
  const storedYears = Object.values(savingsLedger.byOwner).flatMap(data => Object.keys(data.interest).map(month => Number(month.slice(0, 4)))).filter(year => Number.isInteger(year) && year >= 2026 && year <= 9999);
  const maxYear = Math.max(2026, new Date().getFullYear(), savingsYear, ...storedYears);
  const selector = document.querySelector("#savingsYear");
  selector.replaceChildren(...Array.from({ length: Math.min(9999, maxYear + 1) - 2026 + 1 }, (_, index) => new Option(`${2026 + index}`, String(2026 + index))));
  selector.value = String(savingsYear);
  document.querySelector("#savingsEditingScope").textContent = aggregate ? "All Owners is read-only. Select an owner to edit." : `Enter savings interest for ${ownerName(selectedOwnerId)}. Changes are saved automatically.`;
  document.querySelector("#addSavingsBankButton").disabled = aggregate;
  document.querySelector("#savingsBankEmpty").hidden = savingsLedger.banks.length > 0;
  const head = document.querySelector("#savingsLedgerHead"), body = document.querySelector("#savingsLedgerBody"), foot = document.querySelector("#savingsLedgerFoot");
  head.replaceChildren(); body.replaceChildren(); foot.replaceChildren();
  const header = document.createElement("tr");
  const monthHeading = document.createElement("th"); monthHeading.scope = "col"; monthHeading.textContent = "Year / Month"; header.appendChild(monthHeading);
  savingsLedger.banks.forEach(bank => {
    const th = document.createElement("th"); th.scope = "col";
    const name = document.createElement("span"); name.textContent = bank.name; th.appendChild(name);
    if (!aggregate) {
      const actions = document.createElement("div"); actions.className = "fx-company-actions";
      const rename = document.createElement("button"); rename.type = "button"; rename.textContent = "Rename"; rename.className = "secondary-button"; rename.setAttribute("aria-label", `Rename ${bank.name}`);
      rename.addEventListener("click", () => renameSavingsBank(bank));
      const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Delete"; remove.className = "danger-button"; remove.setAttribute("aria-label", `Delete ${bank.name}`);
      remove.addEventListener("click", () => removeSavingsBank(bank));
      actions.append(rename, remove); th.appendChild(actions);
    }
    header.appendChild(th);
  });
  const totalHeading = document.createElement("th"); totalHeading.scope = "col"; totalHeading.textContent = "Monthly Total"; header.appendChild(totalHeading); head.appendChild(header);
  for (let month = 1; month <= 12; month++) {
    const key = `${savingsYear}-${String(month).padStart(2, "0")}`;
    const row = document.createElement("tr");
    const label = document.createElement("th"); label.scope = "row"; label.textContent = `${savingsYear}-${String(month).padStart(2, "0")}`; row.appendChild(label);
    savingsLedger.banks.forEach(bank => {
      const td = document.createElement("td");
      if (aggregate) td.textContent = formatYen(savingsCellValue(key, bank.id));
      else {
        const input = document.createElement("input"); input.type = "text"; input.inputMode = "text"; input.spellcheck = false; input.autocapitalize = "off";
        input.value = savingsOwnerData(selectedOwnerId).interest[key]?.[bank.id] ?? ""; input.placeholder = "0";
        input.setAttribute("aria-label", `${savingsYear}-${String(month).padStart(2, "0")} ${bank.name}: savings interest (after tax, JPY)`);
        input.addEventListener("input", () => handleSavingsInput(input, key, bank.id)); td.appendChild(input);
      }
      row.appendChild(td);
    });
    const total = document.createElement("td"); total.id = `savingsMonthTotal-${month}`; row.appendChild(total); body.appendChild(row);
  }
  const footer = document.createElement("tr");
  const label = document.createElement("th"); label.scope = "row"; label.textContent = "Annual Total"; footer.appendChild(label);
  savingsLedger.banks.forEach((bank, index) => { const td = document.createElement("td"); td.id = `savingsBankTotal-${index}`; footer.appendChild(td); });
  const total = document.createElement("td"); total.id = "savingsYearTotal"; footer.appendChild(total); foot.appendChild(footer);
  setSavingsSaveStatus(aggregate ? "Showing All Owners" : "Entries are saved automatically on this device.");
  refreshSavingsTotals();
}

function addSavingsBank() {
  if (selectedOwnerId === "all") return;
  const name = prompt("Enter a bank name. Include an account name to keep accounts separate. The list is shared across owners.")?.trim();
  if (!name) return;
  if (savingsLedger.banks.some(bank => bank.name === name)) return alert("A bank with that name already exists.");
  savingsLedger.banks.push({ id: crypto.randomUUID(), name }); saveSavingsLedger(); renderSavingsLedger();
}

function renameSavingsBank(bank) {
  if (selectedOwnerId === "all") return;
  const name = prompt("Rename this bank for all owners.", bank.name)?.trim();
  if (!name) return;
  if (savingsLedger.banks.some(other => other.id !== bank.id && other.name === name)) return alert("A bank with that name already exists.");
  bank.name = name; saveSavingsLedger(); renderSavingsLedger();
}

function removeSavingsBank(bank) {
  if (selectedOwnerId === "all") return;
  const hasValues = Object.values(savingsLedger.byOwner).some(data => Object.values(data.interest).some(values => values[bank.id] != null && Number(values[bank.id]) !== 0));
  if (hasValues) return alert("A bank with recorded interest cannot be deleted. Clear its amounts for all owners and years first.");
  if (!confirm(`Remove ${bank.name} from the bank list?`)) return;
  Object.values(savingsLedger.byOwner).forEach(data => Object.values(data.interest).forEach(values => delete values[bank.id]));
  savingsLedger.banks = savingsLedger.banks.filter(other => other.id !== bank.id);
  saveSavingsLedger(); renderSavingsLedger();
}

function loadOwners() {
  try {
    const saved = JSON.parse(localStorage.getItem(OWNERS_STORAGE_KEY));
    if (Array.isArray(saved) && saved.length && saved.every(o => o.id && typeof o.name === "string") && new Set(saved.map(o => o.id)).size === saved.length) {
      if (!saved.some(o => o.id === DEFAULT_OWNER_ID)) saved.unshift({ id: DEFAULT_OWNER_ID, name: "Self" });
      return saved;
    }
  } catch (e) {}
  return [{ id: DEFAULT_OWNER_ID, name: "Self" }];
}

function loadOwnerSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(OWNER_SETTINGS_KEY));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) return saved;
  } catch (e) {}
  return { [DEFAULT_OWNER_ID]: { surplusFunds: loadSurplusFunds(), fxHedge: loadFxHedge() } };
}

function scopedSettings(key) {
  if (key === "fxHedge") return fxLedgerSummary();
  const empty = key === "surplusFunds" ? { amount: 0, annualRate: 0 } : { settledProfit: 0, unsettledProfit: 0 };
  if (selectedOwnerId !== "all") return { ...empty, ...ownerSettings[selectedOwnerId]?.[key] };
  const values = owners.map(o => ({ ...empty, ...ownerSettings[o.id]?.[key] }));
  const amount = values.reduce((sum, value) => sum + value.amount, 0);
  return { amount, annualRate: amount ? values.reduce((sum, value) => sum + value.amount * value.annualRate, 0) / amount : 0 };
}

function visibleDeposits() {
  return state.deposits.filter(d => selectedOwnerId === "all" || d.ownerId === selectedOwnerId);
}

function ownerName(id) { return owners.find(o => o.id === id)?.name || "Self"; }

function saveScopedSettings(key, value) {
  if (selectedOwnerId === "all") return;
  ownerSettings[selectedOwnerId] = { ...ownerSettings[selectedOwnerId], [key]: { ...value } };
  localStorage.setItem(OWNER_SETTINGS_KEY, JSON.stringify(ownerSettings));
}

function renderOwnerControls() {
  const selector = document.querySelector("#ownerSelector");
  const formSelector = document.querySelector("#ownerId");
  const previous = formSelector.value;
  selector.replaceChildren(new Option("All Owners", "all"), ...owners.map(o => new Option(o.name, o.id)));
  selector.value = selectedOwnerId;
  formSelector.replaceChildren(...owners.map(o => new Option(o.name, o.id)));
  formSelector.value = owners.some(o => o.id === previous) ? previous : DEFAULT_OWNER_ID;
  document.querySelector("#renameOwnerButton").disabled = selectedOwnerId === "all";
  [els.surplusAmount, els.surplusAnnualRate, els.clearSurplus, els.fxSettledProfit, els.fxUnsettledProfit].forEach(el => el.disabled = selectedOwnerId === "all");
}

function syncScopedInputs() {
  state.surplusFunds = scopedSettings("surplusFunds");
  state.fxHedge = scopedSettings("fxHedge");
  formatSurplusAmount();
  els.surplusAnnualRate.value = state.surplusFunds.annualRate || "";
  els.fxSettledProfit.value = fxLegacyTotal() || "";
  els.fxUnsettledProfit.value = state.fxHedge.unsettledProfit || "";
  els.manualUsdRate.value = "";
}

function viewFromHash() {
  const view = window.location.hash.slice(1);
  return APP_VIEWS.has(view) ? view : "dashboard";
}

function applyView() {
  currentView = viewFromHash();
  els.dashboardView.hidden = currentView !== "dashboard";
  document.querySelector("#detailsView").hidden = currentView !== "details";
  els.depositsView.hidden = currentView !== "active" && currentView !== "matured";
  els.dataView.hidden = currentView !== "data";
  document.querySelector("#fxView").hidden = currentView !== "fx";
  if (currentView === "fx") renderFxLedger();
  document.querySelector("#savingsView").hidden = currentView !== "savings";
  if (currentView === "savings") renderSavingsLedger();

  els.viewLinks.forEach(link => {
    if (link.dataset.viewLink === currentView) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  if (currentView === "active" || currentView === "matured") renderDeposits();
  if (currentView === "dashboard" || currentView === "details") requestAnimationFrame(renderVisibleCharts);
}

function loadDeposits() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(parsed)) return parsed.map(normalizeDeposit);
  } catch (e) {}
  return [];
}

function loadSurplusFunds() {
  try {
    const saved = JSON.parse(localStorage.getItem(SURPLUS_STORAGE_KEY));
    return {
      amount: Math.max(0, Number(saved?.amount) || 0),
      annualRate: Math.max(0, Number(saved?.annualRate) || 0),
    };
  } catch (e) {
    return { amount: 0, annualRate: 0 };
  }
}

function saveSurplusFunds() {
  saveScopedSettings("surplusFunds", state.surplusFunds);
}

function loadFxHedge() {
  try {
    const saved = JSON.parse(localStorage.getItem(FX_HEDGE_STORAGE_KEY));
    return {
      settledProfit: Number(saved?.settledProfit) || 0,
      unsettledProfit: Number(saved?.unsettledProfit) || 0,
    };
  } catch (e) {
    return { settledProfit: 0, unsettledProfit: 0 };
  }
}

function normalizeDeposit(deposit) {
  const currency = deposit.currency || "JPY";
  const fxRate = currency === "JPY" ? 1 : Number(deposit.fxRate || deposit.initialFxRate || 1);
  return {
    ...deposit,
    id: deposit.id || crypto.randomUUID(),
    ownerId: owners.some(o => o.id === deposit.ownerId) ? deposit.ownerId : DEFAULT_OWNER_ID,
    currency,
    principal: Number(deposit.principal || 0),
    annualRate: Number(deposit.annualRate || 0),
    dayBasis: Number(deposit.dayBasis || 365),
    taxRate: Number(deposit.taxRate ?? 20.315),
    initialFxRate: currency === "JPY" ? 1 : Number(deposit.initialFxRate || fxRate),
    fxRate,
    interestReceiptFxRate: currency === "JPY" ? 1 : Number(deposit.interestReceiptFxRate || 0),
    conversionFxRate: currency === "JPY" ? 1 : Number(deposit.conversionFxRate || 0),
    afterMaturity: deposit.afterMaturity || "close",
    fxUpdatedAt: deposit.fxUpdatedAt || "",
  };
}

function saveDeposits() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.deposits));
}

function dateAtMidnight(value) {
  const d = value instanceof Date ? new Date(value) : new Date(`${value}T00:00:00`);
  d.setHours(0,0,0,0);
  return d;
}

function addDays(date, n) {
  const d = dateAtMidnight(date);
  d.setDate(d.getDate() + n);
  return d;
}

function diffDays(from, to) {
  return Math.round((dateAtMidnight(to) - dateAtMidnight(from)) / 86400000);
}

function isActiveOn(deposit, date) {
  const d = dateAtMidnight(date);
  return d >= dateAtMidnight(deposit.startDate) && d < dateAtMidnight(deposit.maturityDate);
}

function isHeldOn(deposit, date) {
  const d = dateAtMidnight(date);
  return d >= dateAtMidnight(deposit.startDate) && d < dateAtMidnight(deposit.maturityDate);
}

function isMaturedOn(deposit, date = new Date()) {
  return dateAtMidnight(date) >= dateAtMidnight(deposit.maturityDate);
}

function grossDailyInterest(deposit) {
  return Number(deposit.principal) * (Number(deposit.annualRate) / 100) / Number(deposit.dayBasis);
}

function accruedInterestDays(deposit, date = new Date()) {
  const start = dateAtMidnight(deposit.startDate);
  // Include today's interest, capped at the day before maturity.
  const end = new Date(Math.min(addDays(date, 1), dateAtMidnight(deposit.maturityDate)));
  return Math.max(0, diffDays(start, end));
}

function accruedNetInterest(deposit, date = new Date()) {
  return netDailyInterest(deposit) * accruedInterestDays(deposit, date);
}

function netDailyInterest(deposit) {
  return grossDailyInterest(deposit) * (1 - Number(deposit.taxRate) / 100);
}

function convertToYen(value, deposit) {
  return value * Number(deposit.fxRate || 1);
}

function convertToInitialYen(value, deposit) {
  return value * Number(deposit.initialFxRate || deposit.fxRate || 1);
}

function maturityNetInterest(deposit) {
  return netDailyInterest(deposit) * Math.max(0, diffDays(deposit.startDate, deposit.maturityDate));
}

function interestConversionRate(deposit) {
  if (deposit.currency === "JPY") return 1;
  // Keep interest on the deposit-date basis, including after maturity.
  // Any difference at yen conversion is accounted for as realized FX profit.
  return Number(deposit.initialFxRate || deposit.fxRate || 1);
}

function principalValuationRate(deposit, date = new Date()) {
  if (deposit.currency === "JPY") return 1;
  if (isMaturedOn(deposit, date) && Number(deposit.conversionFxRate) > 0) {
    return Number(deposit.conversionFxRate);
  }
  return Number(deposit.fxRate || 1);
}

function principalFxGainLoss(deposit, date = new Date()) {
  if (deposit.currency === "JPY") return 0;
  if (isMaturedOn(deposit, date) && Number(deposit.conversionFxRate) <= 0) return 0;
  return Number(deposit.principal) * (principalValuationRate(deposit, date) - Number(deposit.initialFxRate));
}

function interestFxGainLoss(deposit, date = new Date()) {
  if (deposit.currency === "JPY" || !isMaturedOn(deposit, date)) return 0;
  const conversionRate = Number(deposit.conversionFxRate);
  if (conversionRate <= 0) return 0;
  return maturityNetInterest(deposit) * (conversionRate - interestConversionRate(deposit));
}

function realizedDepositAnnualYield(deposit, date = new Date()) {
  if (deposit.currency === "JPY" || !isMaturedOn(deposit, date)) return null;
  const days = diffDays(deposit.startDate, deposit.maturityDate);
  const principal = Number(deposit.principal);
  const initialRate = Number(deposit.initialFxRate);
  const conversionRate = Number(deposit.conversionFxRate);
  if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(principal) || principal <= 0 || !Number.isFinite(initialRate) || initialRate <= 0 || !Number.isFinite(conversionRate) || conversionRate <= 0) return null;
  const investedYen = principal * initialRate;
  const receivedYen = (principal + maturityNetInterest(deposit)) * conversionRate;
  const multiple = receivedYen / investedYen;
  if (!Number.isFinite(multiple) || multiple <= 0) return null;
  const annualYield = (multiple - 1) * 365 / days * 100;
  return Number.isFinite(annualYield) ? annualYield : null;
}

function provisionalDepositAnnualYield(deposit, date = new Date()) {
  if (deposit.currency === "JPY" || !isHeldOn(deposit, date)) return null;
  const days = diffDays(deposit.startDate, deposit.maturityDate);
  const principal = Number(deposit.principal);
  const initialRate = Number(deposit.initialFxRate);
  const currentRate = Number(deposit.fxRate);
  if (!Number.isFinite(days) || days <= 0 || !Number.isFinite(principal) || principal <= 0 || !Number.isFinite(initialRate) || initialRate <= 0 || !Number.isFinite(currentRate) || currentRate <= 0) return null;
  const investedYen = principal * initialRate;
  const plannedInterestYen = maturityNetInterest(deposit) * initialRate;
  const principalFx = principal * (currentRate - initialRate);
  const annualYield = (plannedInterestYen + principalFx) / investedYen * 365 / days * 100;
  return Number.isFinite(annualYield) ? annualYield : null;
}

function dailyInterestFor(deposit, date, net = true) {
  if (!isActiveOn(deposit, date)) return 0;
  const native = net ? netDailyInterest(deposit) : grossDailyInterest(deposit);
  return native * interestConversionRate(deposit);
}

function totalInterestOn(date, net = true, includeSavings = true) {
  return visibleDeposits().reduce((sum, d) => sum + dailyInterestFor(d, date, net), 0) + (net && includeSavings ? savingsInterestOn(date) : 0);
}

function cumulativeInterest(from, to, net = true, includeSavings = true) {
  let total = 0;
  for (let d = dateAtMidnight(from); d <= dateAtMidnight(to); d = addDays(d, 1)) {
    total += totalInterestOn(d, net, includeSavings);
  }
  return total;
}

function depositFxBreakdown(deposits = visibleDeposits(), date = new Date()) {
  return deposits.reduce((result, deposit) => {
    if (deposit.currency !== SUPPORTED_FOREIGN_CURRENCY) return result;
    if (isMaturedOn(deposit, date)) {
      result.realized += principalFxGainLoss(deposit, date) + interestFxGainLoss(deposit, date);
    } else if (isHeldOn(deposit, date)) {
      result.unrealized += principalFxGainLoss(deposit, date);
    }
    return result;
  }, { realized: 0, unrealized: 0 });
}

function fxGainLoss(deposits = visibleDeposits(), date = new Date()) {
  const breakdown = depositFxBreakdown(deposits, date);
  return breakdown.realized + breakdown.unrealized;
}

function fxHedgeGainLoss() {
  const summary = fxLedgerSummary();
  return summary.settledProfit + summary.unsettledProfit;
}

function totalCurrencyGainLoss() {
  return fxGainLoss() + fxHedgeGainLoss();
}

function foreignDeposits(date = new Date()) {
  return visibleDeposits().filter(d => d.currency === SUPPORTED_FOREIGN_CURRENCY && isHeldOn(d, date));
}

function formatYen(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "JPY", maximumFractionDigits: 0
  }).format(value || 0);
}

function formatWholeAmount(value, currency = "JPY") {
  const amount = Math.trunc(Number(value) || 0);
  return currency === "USD" ? new Intl.NumberFormat("en-US").format(amount) + " USD" : formatYen(amount);
}

function formatSurplusAmount() {
  els.surplusAmount.value = state.surplusFunds.amount ? new Intl.NumberFormat("en-US").format(Math.trunc(state.surplusFunds.amount)) : "";
}

function renderForecastAmounts(container, date, title, totalValue, rates, values, format, itemLabel = rate => "APR " + rate + "%") {
  container.replaceChildren();
  const table = document.createElement("table"); table.className = "forecast-amount-table";
  const caption = document.createElement("caption"); caption.textContent = formatDate(date) + " " + title; table.appendChild(caption);
  const body = document.createElement("tbody");
  const row = (label, amount, isTotal = false) => {
    const tr = document.createElement("tr"); if (isTotal) tr.className = "forecast-total";
    const th = document.createElement("th"); th.scope = "row"; th.textContent = label;
    const td = document.createElement("td"); td.textContent = format(amount); tr.append(th, td); body.appendChild(tr);
  };
  row("Total", totalValue, true);
  rates.forEach((rate, index) => row(itemLabel(rate), values[index]));
  table.appendChild(body); container.appendChild(table);
}

function formatYenPrecise(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "JPY", minimumFractionDigits: 2, maximumFractionDigits: 2
  }).format(value || 0);
}

function formatCompactYen(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "JPY", notation: "compact", maximumFractionDigits: 1
  }).format(value || 0);
}

function formatNative(value, currency) {
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2
  }).format(value || 0);
}

function formatDate(date) {
  return new Intl.DateTimeFormat("en-US", { month: "numeric", day: "numeric" }).format(dateAtMidnight(date));
}

function activeDepositCurrencyBalances(active) {
  const balances = new Map();
  for (const deposit of active) {
    const { currency } = deposit;
    const principal = Number(deposit.principal);
    const balance = balances.get(currency) || { currency, principal: 0, yen: 0, initialYen: 0, count: 0 };
    balance.count++;
    balance.principal += principal;
    balance.yen += convertToYen(principal, deposit);
    balance.initialYen += convertToInitialYen(principal, deposit);
    balances.set(currency, balance);
  }
  return [...balances.values()].sort((a, b) =>
    Number(b.currency === "JPY") - Number(a.currency === "JPY") || a.currency.localeCompare(b.currency));
}

function renderActiveDepositBalances(balances, count, totalYen) {
  const list = document.querySelector("#activeCurrencyBalances");
  const rates = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amounts = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
  list.replaceChildren(...[{ currency: "Total", count, yen: totalYen }, ...balances].map(({ currency, principal, yen, initialYen, count }) => {
    const row = document.createElement("div");
    const label = document.createElement("dt");
    const balance = document.createElement("dd");
    label.textContent = currency;
    const countText = document.createElement("span");
    countText.textContent = count + (count === 1 ? " deposit" : " deposits");
    label.append(countText);
    balance.textContent = formatYen(yen);
    if (principal !== undefined && currency !== "JPY") {
      const detail = document.createElement("small");
      const averageRate = principal > 0 ? rates.format(initialYen / principal) + " JPY/" + currency : "—";
      detail.textContent = "(" + amounts.format(principal) + " " + currency + " · Avg. initial rate: " + averageRate + ")";
      balance.append(detail);
    }
    row.append(label, balance);
    return row;
  }));
}

function upcomingMaturities(today) {
  return visibleDeposits()
    .map(deposit => ({ deposit, days: diffDays(today, deposit.maturityDate) }))
    .filter(({ days }) => days >= 0 && days < 7)
    .sort((a, b) => a.days - b.days);
}

function renderUpcomingMaturities(today) {
  const actions = {
    close: "Close Deposit",
    principal: "Renew Principal",
    compound: "Renew Principal and Interest",
  };
  const rows = upcomingMaturities(today).map(({ deposit, days }) => {
    const row = document.createElement("li");
    const date = document.createElement("time");
    date.dateTime = deposit.maturityDate;
    date.textContent = days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"}`;
    const bank = document.createElement("span");
    bank.textContent = deposit.bankName;
    const amount = document.createElement("strong");
    amount.textContent = formatNative(deposit.principal, deposit.currency);
    const action = document.createElement("small");
    action.textContent = actions[deposit.afterMaturity] ?? actions.close;
    row.append(date, bank, amount, action);
    return row;
  });
  document.querySelector("#upcomingMaturitiesList").replaceChildren(...rows);
  document.querySelector("#upcomingMaturitiesEmpty").hidden = rows.length > 0;
}

function renderSummary() {
  renderFxHedgeRatio();
  const today = dateAtMidnight(new Date());
  const todayNet = totalInterestOn(today, true, false);
  const active = visibleDeposits().filter(d => isActiveOn(d, today));
  const currencyBalances = activeDepositCurrencyBalances(active);
  const principalYen = currencyBalances.reduce((sum, balance) => sum + balance.yen, 0);
  const breakdown = depositFxBreakdown();
  const fxSummary = fxLedgerSummary();
  const settledHedge = fxSummary.settledProfit;
  const unsettledHedge = fxSummary.unsettledProfit;
  const realizedTotal = breakdown.realized + settledHedge;
  const unrealizedTotal = breakdown.unrealized + unsettledHedge;
  const fxTotal = realizedTotal + unrealizedTotal;
  const foreign = foreignDeposits();
  const maturedForeign = visibleDeposits().filter(d => d.currency === SUPPORTED_FOREIGN_CURRENCY && isMaturedOn(d, today));
  const settledForeign = maturedForeign.filter(d => Number(d.conversionFxRate) > 0);
  const pendingForeign = maturedForeign.length - settledForeign.length;
  const foreignPrincipal = foreign.reduce((sum, d) => sum + Number(d.principal), 0);
  const averageInitialFxRate = foreignPrincipal > 0
    ? foreign.reduce((sum, d) => sum + Number(d.principal) * Number(d.initialFxRate), 0) / foreignPrincipal
    : 0;
  const averageInitialFxRateText = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(averageInitialFxRate);
  const currentRates = [...new Set(foreign.map(d => Number(d.fxRate)))];
  const currentRateText = currentRates.length === 1 ? ` | Current: ${currentRates[0]} JPY` : currentRates.length > 1 ? " | Multiple current rates" : "";
  if (currentRates.length === 1 && document.activeElement !== els.manualUsdRate) {
    els.manualUsdRate.value = currentRates[0];
  }

  const setProfitValue = (element, value) => {
    element.textContent = formatYen(value);
    element.classList.toggle("positive", value > 0);
    element.classList.toggle("negative", value < 0);
  };
  setProfitValue(document.querySelector("#realizedDepositFx"), breakdown.realized);
  setProfitValue(document.querySelector("#settledHedgeFx"), settledHedge);
  setProfitValue(document.querySelector("#unrealizedDepositFx"), breakdown.unrealized);
  setProfitValue(document.querySelector("#unsettledHedgeFx"), unsettledHedge);
  setProfitValue(document.querySelector("#unrealizedFxSubtotal"), unrealizedTotal);
  setProfitValue(document.querySelector("#fxGainLoss"), fxTotal);
  const activeStatus = foreign.length
    ? `Active: ${foreign.length} (Principal: ${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(foreignPrincipal)} USD) | Avg Initial Rate: ${averageInitialFxRateText} JPY${currentRateText}`
    : "No active foreign-currency deposits";
  const maturedStatus = maturedForeign.length
    ? ` | Converted: ${settledForeign.length}${pendingForeign ? ` | Rate Required: ${pendingForeign}` : ""}`
    : "";
  document.querySelector("#fxRateStatus").textContent = `${activeStatus}${maturedStatus}`;
  document.querySelector("#todayInterest").textContent = formatYen(todayNet);
  renderOverviewMonthlyProfit(today);
  renderActiveDepositBalances(currencyBalances, active.length, principalYen);
  renderUpcomingMaturities(today);
  els.activeNavCount.textContent = visibleDeposits().filter(d => !isMaturedOn(d, today)).length;
  els.maturedNavCount.textContent = visibleDeposits().filter(d => isMaturedOn(d, today)).length;
}

function renderSurplusFunds() {
  const annualInterest = state.surplusFunds.amount * (state.surplusFunds.annualRate / 100);
  const dailyInterest = annualInterest / 365;
  const netDailyInterest = dailyInterest * (1 - SURPLUS_TAX_RATE / 100);
  els.surplusDailyInterest.textContent = formatWholeAmount(dailyInterest);
  els.surplusDailyInterestNet.textContent = `(After Tax: ${formatWholeAmount(netDailyInterest)})`;
  document.querySelector("#surplusAnnualInterest").textContent = formatWholeAmount(annualInterest);
  document.querySelector("#surplusAnnualInterestNet").textContent = `(After Tax: ${formatWholeAmount(annualInterest * (1 - SURPLUS_TAX_RATE / 100))})`;
}

function renderDeposits() {
  els.list.innerHTML = "";
  const today = dateAtMidnight(new Date());
  const showingMatured = currentView === "matured";
  const sorted = visibleDeposits()
    .filter(deposit => showingMatured ? isMaturedOn(deposit, today) : !isMaturedOn(deposit, today))
    .sort((a,b) => {
      const difference = dateAtMidnight(a.maturityDate) - dateAtMidnight(b.maturityDate);
      return showingMatured ? -difference : difference;
    });
  els.depositViewTitle.textContent = showingMatured ? "Matured Term Deposits" : "Active Term Deposits";
  els.empty.textContent = showingMatured
    ? "No matured term deposits."
    : "No active term deposits.";
  els.empty.hidden = sorted.length > 0;

  sorted.forEach(deposit => {
    const node = els.template.content.cloneNode(true);
    const start = dateAtMidnight(deposit.startDate);
    const maturity = dateAtMidnight(deposit.maturityDate);
    const totalDays = Math.max(1, diffDays(start, maturity));
    const elapsed = Math.min(totalDays, Math.max(0, diffDays(start, today)));
    const progress = Math.round((elapsed / totalDays) * 100);
    const interestDays = Math.max(0, diffDays(start, maturity));
    const netAtMaturity = netDailyInterest(deposit) * interestDays;
    const todayNetNative = isActiveOn(deposit, today) ? netDailyInterest(deposit) : 0;
    const accruedNetNative = accruedNetInterest(deposit, today);
    const matured = isMaturedOn(deposit, today);
    const interestRate = interestConversionRate(deposit);
    const principalRate = principalValuationRate(deposit, today);
    const accruedNetYen = accruedNetNative * interestRate;
    const status = today < start ? "Not Started" : matured ? "Matured" : "Active";
    const remaining = matured ? "Matured" : `${Math.max(0,diffDays(today,maturity))} days`;
    const rateText = deposit.currency === "JPY"
      ? ""
      : matured
        ? ` | Initial: ${deposit.initialFxRate} JPY | Conversion: ${Number(deposit.conversionFxRate) > 0 ? `${deposit.conversionFxRate} JPY` : "Not Set"}`
        : ` | Initial: ${deposit.initialFxRate} JPY | Current: ${deposit.fxRate} JPY`;

    node.querySelector(".currency-badge").textContent = `${deposit.currency} · ${status}`;
    node.querySelector(".deposit-title").textContent = deposit.productName;
    node.querySelector(".deposit-subtitle").textContent = `${ownerName(deposit.ownerId)} | ${deposit.bankName} | ${deposit.startDate} → ${deposit.maturityDate}`;
    node.querySelector(".principal-value").textContent = deposit.currency === "JPY"
      ? formatYen(Number(deposit.principal))
      : `${formatNative(Number(deposit.principal), deposit.currency)} (${formatYen(Number(deposit.principal) * principalRate)})`;
    node.querySelector(".daily-value").textContent = deposit.currency === "JPY"
      ? `${formatYen(todayNetNative)} / day`
      : `${formatNative(todayNetNative, deposit.currency)} (${formatYen(todayNetNative * interestRate)}) / day`;
    node.querySelector(".accrued-interest-value").textContent = formatYenPrecise(accruedNetYen);
    const fxMetric = node.querySelector(".principal-fx-metric");
    const individualFxGainLoss = principalFxGainLoss(deposit, today);
    fxMetric.hidden = deposit.currency === "JPY";
    fxMetric.querySelector(".principal-fx-value").textContent = matured && Number(deposit.conversionFxRate) <= 0
      ? "JPY conversion rate not set"
      : formatYen(individualFxGainLoss);
    fxMetric.classList.toggle("positive", individualFxGainLoss > 0);
    fxMetric.classList.toggle("negative", individualFxGainLoss < 0);
    const interestFxMetric = node.querySelector(".interest-fx-metric");
    const individualInterestFxGainLoss = interestFxGainLoss(deposit, today);
    interestFxMetric.hidden = deposit.currency === "JPY" || !matured;
    interestFxMetric.querySelector(".interest-fx-value").textContent = Number(deposit.conversionFxRate) <= 0
      ? "JPY conversion rate not set"
      : formatYen(individualInterestFxGainLoss);
    interestFxMetric.classList.toggle("positive", individualInterestFxGainLoss > 0);
    interestFxMetric.classList.toggle("negative", individualInterestFxGainLoss < 0);
    node.querySelector(".maturity-interest-value").textContent = deposit.currency === "JPY"
      ? formatYen(netAtMaturity)
      : `${formatNative(netAtMaturity, deposit.currency)} (${formatYen(netAtMaturity * interestRate)})`;
    const yieldMetric = node.querySelector(".realized-yield-metric");
    yieldMetric.hidden = deposit.currency === "JPY";
    yieldMetric.querySelector(".deposit-yield-label").textContent = matured
      ? "Realized Annualized Return (Including FX)" : "Estimated Annualized Return (Including FX)";
    const annualYield = matured ? realizedDepositAnnualYield(deposit, today) : provisionalDepositAnnualYield(deposit, today);
    if (!matured) {
      const note = yieldMetric.querySelector(".realized-yield-note");
      note.textContent = "Planned after-tax interest + principal FX P&L\nSimple annualization; interest FX P&L excluded";
      note.title = "Estimated annualized return = (planned after-tax maturity interest × initial rate + principal × [current rate − initial rate]) / (principal × initial rate) × 365 / term days × 100. The full term runs from deposit date to maturity.";
    }
    yieldMetric.querySelector(".realized-yield-value").textContent = annualYield === null
      ? !matured && today < start ? "Available after the deposit starts" : matured && Number(deposit.conversionFxRate) <= 0 ? "Available after JPY conversion" : "Not Available"
      : `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(annualYield)}%`;
    yieldMetric.classList.toggle("positive", annualYield !== null && annualYield > 0);
    yieldMetric.classList.toggle("negative", annualYield !== null && annualYield < 0);
    node.querySelector(".remaining-days").textContent = remaining;
    node.querySelector(".progress-bar").style.width = `${progress}%`;
    node.querySelector(".deposit-note").textContent =
      `APR: ${deposit.annualRate}% | Tax: ${deposit.taxRate}%${rateText}`;

    node.querySelector(".edit-button").addEventListener("click", () => openDialog(deposit));
    node.querySelector(".delete-button").addEventListener("click", () => {
      if (confirm(`Delete ${deposit.productName}?`)) {
        state.deposits = state.deposits.filter(d => d.id !== deposit.id);
        saveDeposits();
        render();
      }
    });

    els.list.appendChild(node);
  });
}

// Derive colors from the rate itself, independent of month, owner and currency.
function monthlyDailyAverage(days) {
  return days.length ? days.reduce((sum, day) => sum + day.total, 0) / days.length : 0;
}

function depositRateColor(rate) {
  const key = String(Number(rate));
  let hash = 2166136261;
  for (const character of key) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  hash ^= hash >>> 16; hash = Math.imul(hash, 0x45d9f3b); hash ^= hash >>> 16;
  return "hsl(" + ((hash >>> 0) % 360) + ",65%,52%)";
}

function depositBalanceForecast(today = new Date(), dayCount = 30) {
  const start = dateAtMidnight(today);
  const deposits = visibleDeposits().filter(d => Number.isFinite(Number(d.annualRate)) && Number.isFinite(convertToYen(Number(d.principal), d)) && Number(d.principal) > 0);
  const rates = [...new Set(deposits.filter(d => dateAtMidnight(d.startDate) <= addDays(start, dayCount - 1) && dateAtMidnight(d.maturityDate) > start).map(d => Number(d.annualRate)))].sort((a, b) => a - b);
  const days = Array.from({ length: dayCount }, (_, index) => {
    const date = addDays(start, index);
    const balances = rates.map(rate => deposits.filter(d => Number(d.annualRate) === rate && isHeldOn(d, date)).reduce((sum, d) => sum + convertToYen(Number(d.principal), d), 0));
    return { date, balances, total: balances.reduce((sum, amount) => sum + amount, 0) };
  });
  return { rates, days };
}

function selectHistoryDate(sourceId, value, reveal = false) {
  historySelectedDate = value;
  historySelectionBindings.forEach((binding, id) => {
    if (![...binding.selector.options].some(option => option.value === value)) return;
    binding.selector.value = value;
    binding.update(reveal || id !== sourceId);
  });
}

function bindForecastDateSelection(chart, selector, bounds, coordinateWidth, update) {
  historySelectionBindings.set(selector.id, { chart, selector, update });
  let origin = null, moved = false;
  const choose = (index, reveal = false) => {
    selector.selectedIndex = Math.max(0, Math.min(selector.options.length - 1, index));
    selectHistoryDate(selector.id, selector.value, reveal);
  };
  chart.onpointerdown = event => { origin = { x: event.clientX, y: event.clientY }; moved = false; };
  chart.onpointermove = event => {
    if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) moved = true;
  };
  chart.onpointercancel = () => { moved = true; origin = null; };
  chart.onclick = event => {
    if (moved) { moved = false; origin = null; return; }
    const rect = chart.getBoundingClientRect();
    const x = (event.clientX - rect.left) * coordinateWidth / rect.width;
    const y = (event.clientY - rect.top) * bounds.coordinateHeight / rect.height;
    if (x < bounds.left || x >= bounds.left + bounds.width || y < bounds.top || y > bounds.bottom) return;
    choose(Math.floor((x - bounds.left) / bounds.width * selector.options.length));
    origin = null;
  };
  chart.tabIndex = 0;
  chart.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight Home End");
  chart.setAttribute("aria-roledescription", "Interactive chart; tap or use arrow keys to select a date");
  chart.onkeydown = event => {
    const moves = { ArrowLeft: selector.selectedIndex - 1, ArrowRight: selector.selectedIndex + 1, Home: 0, End: selector.options.length - 1 };
    if (!Object.hasOwn(moves, event.key)) return;
    event.preventDefault(); choose(moves[event.key], true);
  };
}

function revealForecastDay(chart, columnCenter, coordinateWidth) {
  const container = chart.parentElement;
  const position = columnCenter / coordinateWidth * chart.getBoundingClientRect().width;
  const margin = 35;
  if (position < container.scrollLeft + margin || position > container.scrollLeft + container.clientWidth - margin) {
    container.scrollTo({ left: Math.max(0, position - container.clientWidth / 2), behavior: "auto" });
  }
}

function depositHistoryPeriod() {
  return { start: new Date(depositHistoryYear, depositHistoryMonth - 1, 1), days: new Date(depositHistoryYear, depositHistoryMonth, 0).getDate() };
}

function renderDepositHistoryControls() {
  const years = [...new Set([...availableProfitYears(), depositHistoryYear])].sort((a, b) => a - b);
  const year = document.querySelector("#historyYear");
  year.replaceChildren(...years.map(value => new Option(String(value), String(value)))); year.value = String(depositHistoryYear);
  const month = document.querySelector("#historyMonth");
  month.replaceChildren(...Array.from({ length: 12 }, (_, index) => new Option((index + 1) + "Month", String(index + 1)))); month.value = String(depositHistoryMonth);
}

function renderDepositBalanceForecast() {
  const period = depositHistoryPeriod();
  const model = depositBalanceForecast(period.start, period.days);
  const monthlyAverage = monthlyDailyAverage(model.days);
  const svg = document.querySelector("#depositBalanceChart");
  const legend = document.querySelector("#depositBalanceLegend");
  const selector = document.querySelector("#depositBalanceDate");
  const previous = historySelectedDate || selector.value;
  svg.replaceChildren(); legend.replaceChildren();
  const colors = model.rates.map(depositRateColor);
  const add = (tag, attributes, text, parent = svg) => {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
    if (text !== undefined) element.textContent = text;
    parent.appendChild(element); return element;
  };
  add("title", {}, "Monthly Deposit Balance by Interest Rate (JPY)");
  const max = Math.max(...model.days.map(day => day.total), 1) * 1.1;
  const left = 85, top = 15, height = 240, width = 890, step = width / model.days.length;
  for (let index = 0; index <= 4; index++) {
    const value = max * index / 4, y = top + height * (1 - index / 4);
    add("line", { x1: left, x2: left + width, y1: y, y2: y, stroke: "#dfe6f0" });
    add("text", { x: left - 8, y: y + 4, "text-anchor": "end", fill: "#667085", "font-size": 13 }, formatCompactYen(value));
  }
  model.days.forEach((day, index) => {
    let bottom = 0;
    day.balances.forEach((amount, rateIndex) => {
      if (amount <= 0) return;
      const rect = add("rect", { x: left + index * step + 1, y: top + height * (1 - (bottom + amount) / max), width: step - 2, height: height * amount / max, fill: colors[rateIndex], "data-balance-index": index });
      add("title", {}, `${formatDate(day.date)} | APR ${model.rates[rateIndex]}%: ${formatYen(amount)} | Total: ${formatYen(day.total)}`, rect);
      bottom += amount;
    });
    if ([0, 5, 10, 15, 20, 25, model.days.length - 1].includes(index)) add("text", { x: left + (index + 0.5) * step, y: 281, "text-anchor": "middle", fill: "#667085", "font-size": 13 }, `${day.date.getMonth() + 1}/${day.date.getDate()}`);
  });
  const averageY = top + height * (1 - monthlyAverage / max);
  add("line", { id: "depositBalanceAverageLine", x1: left, x2: left + width, y1: averageY, y2: averageY, stroke: "#344054", "stroke-width": 2, "stroke-dasharray": "7 4", "pointer-events": "none", "data-average": monthlyAverage });
  add("text", { x: left + 6, y: Math.max(top + 14, averageY - 6), "text-anchor": "start", fill: "#344054", "font-size": 13, "font-weight": 700, stroke: "white", "stroke-width": 3, "paint-order": "stroke", "pointer-events": "none" }, "Monthly Avg " + formatWholeAmount(monthlyAverage));
  document.querySelector("#depositBalanceAverage").textContent = "Monthly Average Balance: " + formatWholeAmount(monthlyAverage);
  if (!model.rates.length) add("text", { x: 530, y: 130, "text-anchor": "middle", fill: "#667085", "font-size": 16 }, "No term deposits in this period.");
  model.rates.forEach((rate, index) => {
    const item = document.createElement("span"), swatch = document.createElement("i");
    swatch.style.backgroundColor = colors[index]; item.append(swatch, document.createTextNode(`APR ${rate}%`)); legend.appendChild(item);
  });
  const selectionFrame = add("rect", { x: left, y: top, width: step, height, fill: "none", stroke: "#172033", "stroke-width": 2, "pointer-events": "none" });
  const selectionLabel = add("text", { x: left, y: 11, fill: "#172033", "font-size": 12, "font-weight": 700 });
  selector.replaceChildren(...model.days.map(day => new Option(formatDate(day.date), profitDateValue(day.date))));
  if (model.days.some(day => profitDateValue(day.date) === previous)) selector.value = previous;
  const showDetail = (reveal = false) => {
    const day = model.days.find(day => profitDateValue(day.date) === selector.value) || model.days[0];
    const index = model.days.indexOf(day);
    svg.querySelectorAll("[data-balance-index]").forEach(rect => rect.setAttribute("opacity", Number(rect.dataset.balanceIndex) === index ? "1" : "0.25"));
    selectionFrame.setAttribute("x", left + index * step);
    selectionLabel.setAttribute("x", Math.min(left + index * step, 900));
    selectionLabel.textContent = "Selected " + (day.date.getMonth() + 1) + "/" + day.date.getDate();
    svg.setAttribute("aria-label", "Deposit Balance by Rate — Selected Date: " + profitDateValue(day.date));
    if (reveal) revealForecastDay(svg, left + (index + 0.5) * step, 1000);
    const detail = document.querySelector("#depositBalanceDetail");
    renderForecastAmounts(detail, day.date, "Deposit Balance", day.total, model.rates, day.balances, formatYen);
  };
  selector.onchange = () => selectHistoryDate(selector.id, selector.value, true); showDetail();
  bindForecastDateSelection(svg, selector, { left, width, top, bottom: top + height, coordinateHeight: 300 }, 1000, showDetail);
  document.querySelector("#depositBalanceSummary").textContent = `${formatDate(model.days[0].date)} ${formatYen(model.days[0].total)} → ${formatDate(model.days.at(-1).date)} ${formatYen(model.days.at(-1).total)}`;
}

function dailyTermInterestForecast(today = new Date(), currency = "all", dayCount = 30) {
  if (!["all", "JPY", "USD"].includes(currency)) currency = "all";
  const deposits = visibleDeposits().filter(d => currency === "all" || d.currency === currency);
  const start = dateAtMidnight(today), last = addDays(start, dayCount - 1);
  const rates = [...new Set(deposits.filter(d => dateAtMidnight(d.startDate) <= last && dateAtMidnight(d.maturityDate) > start).map(d => Number(d.annualRate)))].filter(Number.isFinite).sort((a, b) => a - b);
  return { currency, rates, days: Array.from({ length: dayCount }, (_, index) => {
    const date = addDays(start, index);
    const values = rates.map(rate => deposits.filter(d => Number(d.annualRate) === rate && isHeldOn(d, date)).reduce((sum, d) => sum + grossDailyInterest(d) * (currency === "all" ? interestConversionRate(d) : 1), 0));
    const held = deposits.filter(d => isHeldOn(d, date));
    const principal = held.reduce((sum, d) => sum + Number(d.principal) * (currency === "all" ? interestConversionRate(d) : 1), 0);
    const weightedAnnual = held.reduce((sum, d) => sum + Number(d.principal) * (currency === "all" ? interestConversionRate(d) : 1) * Number(d.annualRate), 0);
    return { date, values, total: values.reduce((sum, value) => sum + value, 0), principal, weightedAnnual, yieldRate: principal > 0 ? weightedAnnual / principal : null };
  }) };
}

function monthlyWeightedYield(days) {
  const principalDays = days.reduce((sum, day) => sum + day.principal, 0);
  return principalDays > 0 ? days.reduce((sum, day) => sum + day.weightedAnnual, 0) / principalDays : null;
}

function formatYieldPercent(value) {
  return value === null ? "—" : new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(value) + "%";
}

function renderChart() {
  renderDepositHistoryControls();
  renderDepositBalanceForecast();
  const period = depositHistoryPeriod();
  const model = dailyTermInterestForecast(period.start, document.querySelector("#dailyInterestCurrency").value, period.days);
  const monthlyAverage = monthlyDailyAverage(model.days);
  const averageYield = monthlyWeightedYield(model.days);
  document.querySelector("#dailyYieldAverage").textContent = "Monthly Average Yield (Pre-Tax APR): " + formatYieldPercent(averageYield);
  const format = value => formatWholeAmount(value, model.currency === "USD" ? "USD" : "JPY");
  document.querySelector("#dailyInterestAverage").textContent = "Monthly Average Daily Interest: " + format(monthlyAverage);
  const colors = model.rates.map(depositRateColor);
  const canvas = els.chart, ctx = canvas.getContext("2d");
  const width = Math.max(700, canvas.parentElement.clientWidth), height = 280, ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio; canvas.height = height * ratio;
  canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; ctx.scale(ratio, ratio);
  const left = 100, top = 20, plotHeight = 210, plotWidth = width - left - 80;
  const max = Math.max(...model.days.map(day => day.total), 0.01) * 1.1;
  const yieldMax = Math.max(...model.days.map(day => day.yieldRate || 0), 0.1) * 1.1;
  const yieldY = value => top + plotHeight * (1 - value / yieldMax);
  const step = plotWidth / model.days.length;
  const draw = selectedIndex => {
  ctx.clearRect(0, 0, width, height); ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = "#667085"; ctx.strokeStyle = "#dfe6f0";
  for (let index = 0; index <= 4; index++) {
    const y = top + plotHeight * (1 - index / 4);
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotWidth, y); ctx.stroke();
    ctx.fillText(format(max * index / 4), 2, y + 4);
  }
  model.days.forEach((day, index) => {
    ctx.globalAlpha = index === selectedIndex ? 1 : 0.25;
    let bottom = 0;
    day.values.forEach((value, rateIndex) => {
      ctx.fillStyle = colors[rateIndex];
      ctx.fillRect(left + index * step + 1, top + plotHeight * (1 - (bottom + value) / max), step - 2, plotHeight * value / max);
      bottom += value;
    });
    ctx.globalAlpha = 1;
    if ([0, 5, 10, 15, 20, 25, model.days.length - 1].includes(index)) {
      ctx.fillStyle = "#667085"; ctx.fillText(`${day.date.getMonth() + 1}/${day.date.getDate()}`, left + index * step - 3, 260);
    }
  });
  if (!model.rates.length) { ctx.fillStyle = "#667085"; ctx.fillText("No term deposits in this period.", left + 40, 120); }
  const averageY = top + plotHeight * (1 - monthlyAverage / max);
  ctx.strokeStyle = "#344054"; ctx.lineWidth = 2; ctx.setLineDash([7, 4]);
  ctx.beginPath(); ctx.moveTo(left, averageY); ctx.lineTo(left + plotWidth, averageY); ctx.stroke(); ctx.setLineDash([]);
  canvas.dataset.monthlyAverage = String(monthlyAverage);
  ctx.fillStyle = "#6941c6";
  for (let tick = 0; tick <= 4; tick++) {
    const rate = yieldMax * tick / 4;
    ctx.fillText(new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(rate) + "%", left + plotWidth + 8, yieldY(rate) + 4);
  }
  ctx.fillText("APR", left + plotWidth + 8, 12);
  ctx.strokeStyle = "#6941c6"; ctx.lineWidth = 2.5; ctx.beginPath();
  let connected = false;
  model.days.forEach((day, index) => {
    if (day.yieldRate === null) { connected = false; return; }
    const x = left + (index + 0.5) * step, y = yieldY(day.yieldRate);
    if (connected) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    connected = true;
  });
  ctx.stroke();
  ctx.fillStyle = "#6941c6";
  // Dots also make isolated operating days visible.
  model.days.forEach((day, index) => {
    if (day.yieldRate === null) return;
    ctx.beginPath(); ctx.arc(left + (index + 0.5) * step, yieldY(day.yieldRate), 2, 0, Math.PI * 2); ctx.fill();
  });
  if (averageYield !== null) {
    ctx.strokeStyle = "#b54708"; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); ctx.beginPath();
    ctx.moveTo(left, yieldY(averageYield)); ctx.lineTo(left + plotWidth, yieldY(averageYield)); ctx.stroke(); ctx.setLineDash([]);
  }
  canvas.dataset.monthlyYield = averageYield === null ? "" : String(averageYield);
  ctx.strokeStyle = "#172033"; ctx.lineWidth = 2;
  ctx.strokeRect(left + selectedIndex * step, top, step, plotHeight);
  ctx.lineWidth = 1; ctx.fillStyle = "#172033";
  const selectedDay = model.days[selectedIndex];
  ctx.fillText("Selected " + (selectedDay.date.getMonth() + 1) + "/" + selectedDay.date.getDate(), Math.min(left + selectedIndex * step, left + plotWidth - 76), 12);
  const drawAverageLabel = (text, x, lineY, color) => {
    const y = Math.max(top + 14, lineY - 6), textWidth = ctx.measureText(text).width;
    ctx.fillStyle = "rgba(255,255,255,.95)"; ctx.fillRect(x - 3, y - 12, textWidth + 6, 16);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  };
  drawAverageLabel("Average Interest " + format(monthlyAverage), left + 5, averageY, "#344054");
  if (averageYield !== null) {
    const text = "Average Yield " + formatYieldPercent(averageYield);
    drawAverageLabel(text, left + plotWidth - ctx.measureText(text).width - 5, yieldY(averageYield), "#b54708");
  }
  canvas.setAttribute("aria-label", "Daily Term Interest (Pre-Tax) — Selected Date: " + profitDateValue(selectedDay.date));
  };
  const legend = document.querySelector("#dailyInterestLegend"); legend.replaceChildren();
  model.rates.forEach((rate, index) => {
    const item = document.createElement("span"), swatch = document.createElement("i");
    swatch.style.backgroundColor = colors[index]; item.append(swatch, document.createTextNode(`APR ${rate}%`)); legend.appendChild(item);
  });
  [["Daily Average Yield (Right Axis)", "#6941c6", "solid"], ["Monthly Average Yield (Right Axis)", "#b54708", "dashed"], ["Monthly Average Daily Interest (Left Axis)", "#344054", "dashed"]].forEach(([label, color, style]) => {
    const item = document.createElement("span"), line = document.createElement("i");
    line.style.cssText = "width:22px;height:0;border-radius:0;border-top:2px " + style + " " + color;
    item.append(line, document.createTextNode(label)); legend.appendChild(item);
  });
  const selector = document.querySelector("#dailyInterestDate"), previous = historySelectedDate || selector.value;
  selector.replaceChildren(...model.days.map(day => new Option(formatDate(day.date), profitDateValue(day.date))));
  if (model.days.some(day => profitDateValue(day.date) === previous)) selector.value = previous;
  const detail = (reveal = false) => {
    const day = model.days.find(day => profitDateValue(day.date) === selector.value) || model.days[0];
    const index = model.days.indexOf(day); draw(index);
    if (reveal) revealForecastDay(canvas, left + (index + 0.5) * step, width);
    const container = document.querySelector("#dailyBreakdown");
    renderForecastAmounts(container, day.date, "Daily Term Interest (Pre-Tax)", day.total, model.rates, day.values, format);
    const row = document.createElement("tr"), label = document.createElement("th"), value = document.createElement("td");
    label.scope = "row"; label.textContent = "Average Yield (Pre-Tax APR)"; value.id = "selectedDailyYield"; value.textContent = formatYieldPercent(day.yieldRate);
    row.append(label, value); container.querySelector("tbody").appendChild(row);
  };
  selector.onchange = () => selectHistoryDate(selector.id, selector.value, true); detail();
  bindForecastDateSelection(canvas, selector, { left, width: plotWidth, top, bottom: top + plotHeight, coordinateHeight: height }, width, detail);
}

function renderYieldChart() {
  const canvas = els.yieldChart;
  const ctx = canvas.getContext("2d");
  const cssWidth = canvas.parentElement.clientWidth || 320;
  const ratio = window.devicePixelRatio || 1;
  const width = cssWidth;
  const height = width < 360 ? 230 : 260;
  const padding = { left: width < 360 ? 48 : 66, right: width < 360 ? 12 : 24, top: 24, bottom: 48 };
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const today = dateAtMidnight(new Date());
  const activeDeposits = visibleDeposits().filter(deposit => isActiveOn(deposit, today));
  const active = activeDeposits
    .map(deposit => ({
      deposit,
      principalYen: convertToYen(Number(deposit.principal), deposit),
      annualRate: Number(deposit.annualRate),
    }))
    .filter(item => Number.isFinite(item.principalYen) && item.principalYen > 0 && Number.isFinite(item.annualRate) && item.annualRate >= 0)
    .sort((a, b) => b.annualRate - a.annualRate);
  const invalidCount = activeDeposits.length - active.length;
  const totalPrincipal = active.reduce((sum, item) => sum + item.principalYen, 0);
  const averageYield = totalPrincipal
    ? active.reduce((sum, item) => sum + item.principalYen * item.annualRate, 0) / totalPrincipal
    : 0;
  const maxYield = Math.max(...active.map(item => item.annualRate), 1) * 1.15;
  const yFor = value => padding.top + plotH * (1 - value / maxYield);

  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";

  ctx.strokeStyle = "#e2e8f0";
  ctx.fillStyle = "#667085";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const value = maxYield * (1 - i / 4);
    const y = padding.top + plotH * i / 4;
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
    ctx.fillText(`${value.toFixed(value < 1 ? 2 : 1)}%`, 8, y + 4);
  }

  const principalTicks = width < 500 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
  principalTicks.forEach(portion => {
    const x = padding.left + plotW * portion;
    const label = formatCompactYen(totalPrincipal * portion);
    const labelWidth = ctx.measureText(label).width;
    ctx.fillText(label, Math.min(width - padding.right - labelWidth, Math.max(padding.left, x - labelWidth / 2)), height - 20);
  });

  if (!active.length) {
    ctx.fillStyle = "#8a94a6";
    ctx.font = "14px -apple-system, BlinkMacSystemFont, sans-serif";
    const emptyText = invalidCount
      ? "Check the registered deposit details."
      : "No active term deposits.";
    ctx.fillText(emptyText, padding.left + 12, padding.top + plotH / 2);
    return;
  }

  let cumulativePrincipal = 0;
  const segments = active.map(item => {
    const startX = padding.left + plotW * cumulativePrincipal / totalPrincipal;
    cumulativePrincipal += item.principalYen;
    const endX = padding.left + plotW * cumulativePrincipal / totalPrincipal;
    return { ...item, startX, endX, y: yFor(item.annualRate) };
  });

  ctx.beginPath();
  ctx.moveTo(segments[0].startX, height - padding.bottom);
  segments.forEach((segment, index) => {
    if (index === 0) ctx.lineTo(segment.startX, segment.y);
    else ctx.lineTo(segment.startX, segment.y);
    ctx.lineTo(segment.endX, segment.y);
  });
  ctx.lineTo(width - padding.right, height - padding.bottom);
  ctx.closePath();
  ctx.fillStyle = "rgba(47,111,237,.16)";
  ctx.fill();

  ctx.beginPath();
  segments.forEach((segment, index) => {
    if (index === 0) ctx.moveTo(segment.startX, segment.y);
    else ctx.lineTo(segment.startX, segment.y);
    ctx.lineTo(segment.endX, segment.y);
  });
  ctx.strokeStyle = "#2f6fed";
  ctx.lineWidth = 3;
  ctx.setLineDash([]);
  ctx.stroke();

  const averageY = yFor(averageYield);
  ctx.beginPath();
  ctx.moveTo(padding.left, averageY);
  ctx.lineTo(width - padding.right, averageY);
  ctx.strokeStyle = "#087443";
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 5]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#087443";
  ctx.font = "bold 12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillText(`Avg ${averageYield.toFixed(3)}%`, padding.left + 8, Math.max(padding.top + 14, averageY - 7));

}

function loadProfitSelection() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFIT_SELECTION_KEY));
    if (Array.isArray(saved)) return new Set(saved.filter(key => PROFIT_SERIES.some(series => series.key === key)));
  } catch (e) {}
  return new Set(PROFIT_SERIES.map(series => series.key));
}

function selectedProfitSeries() {
  return PROFIT_SERIES.filter(series => selectedProfitKeys.has(series.key));
}

function filterProfitPoint(point, keys = selectedProfitKeys) {
  const values = Object.fromEntries(PROFIT_SERIES.filter(series => keys.has(series.key)).map(series => [series.key, point.values[series.key] || 0]));
  return { date: point.date, values, value: Object.values(values).reduce((sum, value) => sum + value, 0) };
}

function renderProfitSeriesControls() {
  document.querySelectorAll("[data-profit-series]").forEach(input => {
    input.checked = selectedProfitKeys.has(input.dataset.profitSeries);
    input.closest("label").classList.toggle("selected", input.checked);
  });
  document.querySelector("#profitSeriesStatus").textContent = selectedProfitKeys.size
    ? `${selectedProfitKeys.size} categories shown`
    : "Select P&L categories to display.";
}

function saveProfitSelection() {
  localStorage.setItem(PROFIT_SELECTION_KEY, JSON.stringify([...selectedProfitKeys]));
  renderProfitChart();
}

function availableProfitYears(today = new Date()) {
  const currentYear = dateAtMidnight(today).getFullYear();
  const years = [2026, currentYear, currentYear + 1, profitYear];
  visibleDeposits().forEach(deposit => {
    years.push(Number(deposit.startDate?.slice(0, 4)), Number(deposit.maturityDate?.slice(0, 4)));
  });
  fxScopeOwners().forEach(owner => Object.keys(fxOwnerData(owner.id).realized).forEach(month => years.push(Number(month.slice(0, 4)))));
  fxScopeOwners().forEach(owner => Object.keys(savingsOwnerData(owner.id).interest).forEach(month => years.push(Number(month.slice(0, 4)))));
  const valid = years.filter(year => Number.isInteger(year) && year >= 1000 && year <= 9999);
  const first = Math.min(...valid), last = Math.max(...valid);
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

function datedProfitComponents(date, yearStart, today = new Date()) {
  const day = dateAtMidnight(date);
  const start = dateAtMidnight(yearStart);
  const current = dateAtMidnight(today);
  const result = { depositRealized: 0, depositUnrealized: 0, fxRealized: 0, fxUnrealized: 0 };
  if (day < start) return result;
  result.depositRealized = visibleDeposits().reduce((sum, deposit) => {
    if (deposit.currency !== SUPPORTED_FOREIGN_CURRENCY || !isMaturedOn(deposit, current)) return sum;
    const maturity = dateAtMidnight(deposit.maturityDate);
    if (maturity < start || maturity > day) return sum;
    return sum + principalFxGainLoss(deposit, maturity) + interestFxGainLoss(deposit, maturity);
  }, 0);
  result.fxRealized = fxScopeOwners().reduce((sum, owner) => {
    return sum + Object.entries(fxOwnerData(owner.id).realized).reduce((monthlySum, [month, values]) => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 2026) return monthlySum;
      const monthEnd = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0);
      if (monthEnd < start || monthEnd > day) return monthlySum;
      return monthlySum + Object.values(values).reduce((companySum, value) => companySum + (Number(value) || 0), 0);
    }, 0);
  }, 0);
  // Valuation history is unavailable. Only show today's snapshots and undated
  // legacy realized amounts in the current calendar year, from today onwards.
  if (start.getFullYear() === current.getFullYear() && day >= current) {
    result.depositUnrealized = depositFxBreakdown(visibleDeposits(), current).unrealized;
    result.fxUnrealized = fxLedgerSummary().unsettledProfit;
    result.fxRealized += fxLegacyTotal();
  }
  return result;
}

function datedCurrencyGainLoss(date, yearStart, today = new Date()) {
  return Object.values(datedProfitComponents(date, yearStart, today)).reduce((sum, value) => sum + value, 0);
}

function cumulativeProfitOn(date, yearStart, net = true, today = new Date()) {
  const day = dateAtMidnight(date);
  if (day < dateAtMidnight(yearStart)) return 0;
  return cumulativeInterest(yearStart, day, net) + datedCurrencyGainLoss(day, yearStart, today);
}

function profitChartPoints(yearStart, yearEnd, today = new Date()) {
  let interest = 0;
  const points = [];
  for (let date = dateAtMidnight(yearStart); date <= dateAtMidnight(yearEnd); date = addDays(date, 1)) {
    interest += totalInterestOn(date, true);
    const values = { interest, ...datedProfitComponents(date, yearStart, today) };
    points.push({ date, values, value: Object.values(values).reduce((sum, value) => sum + value, 0) });
  }
  return points;
}

function stackProfitValues(values, seriesList = PROFIT_SERIES) {
  let positive = 0, negative = 0;
  const bands = {};
  seriesList.forEach(series => {
    const value = values[series.key] || 0;
    bands[series.key] = {
      positive: { bottom: positive, top: positive + Math.max(0, value) },
      negative: { bottom: negative, top: negative + Math.min(0, value) },
    };
    positive += Math.max(0, value);
    negative += Math.min(0, value);
  });
  return { bands, positive, negative, total: positive + negative };
}

function profitDateValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function resolveProfitDetailDate(selected, year, today = new Date()) {
  if (!(selected instanceof Date) || !Number.isFinite(selected.getTime())) {
    return year === today.getFullYear() ? dateAtMidnight(today) : new Date(year, 11, 31);
  }
  const month = selected.getMonth();
  const day = Math.min(selected.getDate(), new Date(year, month + 1, 0).getDate());
  return new Date(year, month, day);
}

function profitDateIndex(value, year) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = dateAtMidnight(value);
  if (!Number.isFinite(date.getTime()) || date.getFullYear() !== year || profitDateValue(date) !== value) return null;
  return diffDays(new Date(year, 0, 1), date);
}

function drawProfitDateMarker(point, index) {
  const model = profitChartModel;
  const ctx = els.profitChart.getContext("2d");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, els.profitChart.width, els.profitChart.height);
  ctx.drawImage(model.baseCanvas, 0, 0);
  ctx.restore();
  const x = model.padding.left + model.plotW * index / (model.points.length - 1);
  const y = model.padding.top + model.plotH * (1 - (point.value - model.min) / (model.max - model.min));
  ctx.save();
  ctx.strokeStyle = "#245fc2"; ctx.lineWidth = 1.5; ctx.setLineDash([5, 3]);
  ctx.beginPath(); ctx.moveTo(x, model.padding.top); ctx.lineTo(x, model.height - model.padding.bottom); ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = "#245fc2"; ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.stroke();
  const label = `Selected ${formatDate(point.date)}`;
  ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
  const labelWidth = ctx.measureText(label).width;
  const labelX = Math.min(model.width - labelWidth - 12, Math.max(model.padding.left + 3, x + 6));
  ctx.fillStyle = "rgba(255,255,255,.94)"; ctx.fillRect(labelX - 3, model.padding.top + 17, labelWidth + 6, 18);
  ctx.fillStyle = "#245fc2"; ctx.fillText(label, labelX, model.padding.top + 30);
  ctx.restore();
}

function showProfitPoint(index) {
  if (!profitChartModel) return;
  index = Math.max(0, Math.min(index, profitChartModel.points.length - 1));
  const point = profitChartModel.points[index];
  profitDetailDate = new Date(point.date);
  const dateInput = document.querySelector("#profitDetailDate");
  dateInput.min = profitDateValue(profitChartModel.points[0].date);
  dateInput.max = profitDateValue(profitChartModel.points[profitChartModel.points.length - 1].date);
  dateInput.value = profitDateValue(point.date);
  dateInput.setCustomValidity("");
  document.querySelector("#profitPreviousDay").disabled = index === 0;
  document.querySelector("#profitNextDay").disabled = index === profitChartModel.points.length - 1;
  drawProfitDateMarker(point, index);
  const dateText = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric" }).format(point.date);
  const status = point.date > profitChartModel.today ? "Forecast" : "Actual";
  document.querySelector("#profitDetailHeading").textContent = `Breakdown — ${dateText} (${status})`;
  profitChartModel.series.forEach(series => {
    const element = document.querySelector(`#profitDetail-${series.key}`);
    const value = point.values[series.key];
    element.textContent = formatYen(value);
    element.classList.toggle("negative", value < 0);
  });
  document.querySelector("#profitPointTotal").textContent = formatYen(point.value);
}

function inspectProfitChart(event) {
  if (!profitChartModel) return;
  if (event.type === "pointermove" && event.pointerType === "touch") return;
  const bounds = els.profitChart.getBoundingClientRect();
  const x = (event.clientX - bounds.left) * profitChartModel.width / bounds.width;
  const portion = Math.max(0, Math.min(1, (x - profitChartModel.padding.left) / profitChartModel.plotW));
  showProfitPoint(Math.round(portion * (profitChartModel.points.length - 1)));
}

function monthlyProfitRows(today = new Date(), year = dateAtMidnight(today).getFullYear()) {
  const day = dateAtMidnight(today);
  return Array.from({ length: 12 }, (_, month) => {
    const start = new Date(year, month, 1);
    const end = new Date(year, month + 1, 0);
    const actualEnd = new Date(Math.min(day, end));
    const forecastStart = new Date(Math.max(addDays(day, 1), start));
    const actual = actualEnd >= start ? cumulativeInterest(start, actualEnd, true) : 0;
    const forecast = forecastStart <= end ? cumulativeInterest(forecastStart, end, true) : 0;
    return { month: month + 1, actual, forecast, total: actual + forecast,
      status: end <= day ? "Actual" : start > day ? "Forecast" : "Actual + Forecast" };
  });
}

function renderMonthlyProfit() {
  const body = document.querySelector("#monthlyProfitBody");
  body.replaceChildren();
  const rows = monthlyProfitRows(new Date(), profitYear).filter(row => !profitMonth || row.month === profitMonth);
  document.querySelector("#monthlyProfitTitle").textContent = `Monthly Interest Income — ${profitYear}`;
  document.querySelector("#monthlyProfitCaption").textContent = `Monthly After-Tax Interest: Actual and Forecast — ${profitYear}`;
  document.querySelector("#monthlyProfitTotalLabel").textContent = profitMonth ? "Monthly Total" : "Annual Total";
  const totals = { actual: 0, forecast: 0, total: 0 };
  rows.forEach(row => {
    const tr = document.createElement("tr");
    const month = document.createElement("th");
    month.scope = "row";
    month.textContent = `${row.month}`;
    const status = document.createElement("small");
    status.textContent = row.status;
    month.appendChild(status);
    tr.appendChild(month);
    ["actual", "forecast", "total"].forEach(key => {
      const td = document.createElement("td");
      td.textContent = formatYen(row[key]);
      totals[key] += row[key];
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
  ["actual", "forecast", "total"].forEach(key => {
    document.querySelector(`#monthlyProfit-${key}`).textContent = formatYen(totals[key]);
  });
}

function monthlyOperatingYieldRows(today = new Date(), year = dateAtMidnight(today).getFullYear(), currency = "all") {
  const current = dateAtMidnight(today);
  if (!["JPY", "USD", "all"].includes(currency)) currency = "all";
  const deposits = visibleDeposits().filter(deposit => currency === "all" || deposit.currency === currency);
  return Array.from({ length: 12 }, (_, month) => {
    const start = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 0);
    const end = new Date(Math.min(current, monthEnd));
    if (start > current) return { month: month + 1, elapsedDays: 0, interest: 0, depositFx: 0, hedgeRealized: 0, profit: 0, averageBalance: null, rate: null, future: true, partial: false };
    const elapsedDays = diffDays(start, end) + 1;
    const endExclusive = addDays(end, 1);
    let interest = 0, balanceDays = 0, depositFx = 0;
    deposits.forEach(deposit => {
      const heldStart = new Date(Math.max(start, dateAtMidnight(deposit.startDate)));
      const heldEnd = new Date(Math.min(endExclusive, dateAtMidnight(deposit.maturityDate)));
      const heldDays = Math.max(0, diffDays(heldStart, heldEnd));
      balanceDays += convertToInitialYen(Number(deposit.principal), deposit) * heldDays;
      interest += netDailyInterest(deposit) * interestConversionRate(deposit) * heldDays;
      const maturity = dateAtMidnight(deposit.maturityDate);
      if (deposit.currency === SUPPORTED_FOREIGN_CURRENCY && maturity >= start && maturity <= end) {
        depositFx += principalFxGainLoss(deposit, maturity) + interestFxGainLoss(deposit, maturity);
      }
    });
    const monthKey = `${year}-${String(month + 1).padStart(2, "0")}`;
    // Monthly yields include the current month's registered realized FX immediately.
    // The daily profit graph still recognizes it at month end; undated legacy
    // amounts and unrealized snapshots remain excluded from monthly yields.
    const hedgeRealized = currency !== "JPY" && year >= 2026 ? fxScopeOwners().reduce((sum, owner) => {
      return sum + Object.values(fxOwnerData(owner.id).realized[monthKey] || {}).reduce((companySum, value) => companySum + (Number(value) || 0), 0);
    }, 0) : 0;
    const profit = interest + depositFx + hedgeRealized;
    const averageBalance = balanceDays / elapsedDays;
    return { month: month + 1, elapsedDays, interest, depositFx, hedgeRealized, profit, averageBalance,
      rate: averageBalance > 0 ? profit / averageBalance * 365 / elapsedDays * 100 : null,
      future: false, partial: end < monthEnd };
  });
}

function renderMonthlyOperatingYield() {
  const currencyLabel = yieldCurrency === "all" ? "Total" : yieldCurrency;
  document.querySelector("#yieldCurrency").value = yieldCurrency;
  document.querySelector("#yieldCurrencyNote").textContent = yieldCurrency === "JPY"
    ? "JPY deposits; hedge P&L excluded"
    : yieldCurrency === "USD"
      ? "JPY equivalent; realized hedge P&L included"
      : "JPY equivalent; all currencies";
  document.querySelector("#monthlyYieldTitle").textContent = `Monthly Annualized Return — ${profitYear}`;
  document.querySelector("#monthlyYieldCaption").textContent = `Monthly Annualized Returns and Breakdown — ${profitYear}, ${currencyLabel}`;
  const body = document.querySelector("#monthlyYieldBody");
  body.replaceChildren();
  monthlyOperatingYieldRows(new Date(), profitYear, yieldCurrency).filter(row => !profitMonth || row.month === profitMonth).forEach(row => {
    const tr = document.createElement("tr");
    const label = document.createElement("th"); label.scope = "row"; label.textContent = `${row.month}`;
    const status = document.createElement("small");
    status.textContent = row.future ? "Future" : row.partial ? `Through Today: ${row.elapsedDays} days` : `Actual: ${row.elapsedDays} days`;
    label.appendChild(status); tr.appendChild(label);
    const rate = document.createElement("td"); rate.className = "monthly-yield-rate";
    rate.textContent = row.rate === null ? "—" : `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(row.rate)}%`;
    rate.classList.toggle("negative", row.rate !== null && row.rate < 0);
    if (!row.future && row.averageBalance === 0) rate.title = "Return is unavailable because average balance is zero.";
    tr.appendChild(rate);
    ["averageBalance", "interest", "depositFx", "hedgeRealized", "profit"].forEach(key => {
      const td = document.createElement("td");
      td.textContent = row.future ? "—" : formatYen(row[key]);
      td.classList.toggle("negative", !row.future && row[key] < 0);
      tr.appendChild(td);
    });
    body.appendChild(tr);
  });
}

function profitDisplayPeriod(year, month = 0) {
  return { start: new Date(year, month ? month - 1 : 0, 1), end: new Date(year, month || 12, 0) };
}

const CONFIRMED_PROFIT_SERIES = [
  { key: "termInterest", name: "Term Interest (After Tax)", color: "#2f6fed" },
  { key: "savingsInterest", name: "Savings Interest (After Tax)", color: "#079455" },
  { key: "depositFx", name: "Realized P&L — Deposits", color: "#8750c7" },
  { key: "hedge", name: "Realized P&L — Hedge", color: "#f79009" },
];

function dailyConfirmedProfit(year, month, currency = "all") {
  if (!["all", "JPY", "USD"].includes(currency)) currency = "all";
  const start = new Date(year, month - 1, 1), count = new Date(year, month, 0).getDate();
  const deposits = visibleDeposits().filter(d => currency === "all" || d.currency === currency);
  let cumulativeProfit = 0;
  const days = Array.from({ length: count }, (_, index) => {
    const date = addDays(start, index);
    const values = { termInterest: 0, savingsInterest: currency === "USD" ? 0 : savingsInterestOn(date), depositFx: 0, hedge: 0 };
    deposits.forEach(d => {
      values.termInterest += dailyInterestFor(d, date, true);
      if (d.currency === SUPPORTED_FOREIGN_CURRENCY && dateAtMidnight(d.maturityDate).getTime() === date.getTime()) {
        values.depositFx += principalFxGainLoss(d, date) + interestFxGainLoss(d, date);
      }
    });
    if (index === count - 1 && year >= 2026 && currency !== "JPY") {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      values.hedge = fxScopeOwners().reduce((sum, owner) => sum + Object.values(fxOwnerData(owner.id).realized[key] || {}).reduce((subtotal, value) => subtotal + (Number(value) || 0), 0), 0);
    }
    const total = Object.values(values).reduce((sum, value) => sum + value, 0);
    cumulativeProfit += total;
    return { date, values, total, cumulativeProfit };
  });
  const totals = Object.fromEntries(CONFIRMED_PROFIT_SERIES.map(series => [series.key, days.reduce((sum, day) => sum + day.values[series.key], 0)]));
  return { days, averageProfit: monthlyDailyAverage(days), totalProfit: cumulativeProfit, totals };
}

let overviewProfitMonth;

function renderOverviewMonthlyProfit(today) {
  const months = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() + index - 11, 1);
    return { date, key: profitDateValue(date), model: dailyConfirmedProfit(date.getFullYear(), date.getMonth() + 1) };
  });
  if (!months.some(month => month.key === overviewProfitMonth)) overviewProfitMonth = months.at(-1).key;
  const chart = document.querySelector("#overviewProfitBars");
  const min = Math.min(0, ...months.map(({ model }) => model.totalProfit));
  const max = Math.max(0, ...months.map(({ model }) => model.totalProfit));
  const span = max - min || 1;
  const y = value => (max - value) / span * 100;
  const zero = y(0);
  const monthFormat = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
  chart.style.setProperty("--profit-zero", zero + "%");
  const axis = document.querySelector("#overviewProfitAxis");
  axis.replaceChildren(...(max === min ? [0] : min < 0 && max > 0 ? [max, 0, min] : [max, min]).map(amount => {
    const tick = document.createElement("span");
    tick.style.top = y(amount) + "%";
    tick.textContent = formatCompactYen(amount);
    return tick;
  }));
  const buttons = months.map(({ date, key, model }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "overview-profit-month";
    button.title = monthFormat.format(date) + ": " + formatWholeAmount(model.totalProfit);
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-pressed", String(key === overviewProfitMonth));
    const bar = document.createElement("span");
    bar.className = "overview-profit-bar";
    if (model.totalProfit < 0) bar.classList.add("negative");
    bar.style.top = Math.min(zero, y(model.totalProfit)) + "%";
    bar.style.height = Math.abs(zero - y(model.totalProfit)) + "%";
    const label = document.createElement("span");
    label.className = "overview-profit-month-label";
    label.textContent = String(date.getMonth() + 1);
    button.append(bar, label);
    button.addEventListener("click", () => {
      overviewProfitMonth = key;
      buttons.forEach((item, index) => item.setAttribute("aria-pressed", String(months[index].key === key)));
      renderOverviewProfitBreakdown(model, monthFormat.format(date));
    });
    return button;
  });
  chart.replaceChildren(...buttons);
  document.querySelector("#overviewProfitPeriod").textContent = monthFormat.format(months[0].date) + " – " + monthFormat.format(months.at(-1).date);
  const selected = months.find(month => month.key === overviewProfitMonth);
  renderOverviewProfitBreakdown(selected.model, monthFormat.format(selected.date));
}

function renderOverviewProfitBreakdown(model, monthLabel) {
  document.querySelector("#overviewProfitSelectedMonth").textContent = monthLabel;
  const rows = CONFIRMED_PROFIT_SERIES.map(({ key, name }) => [name, model.totals[key]]);
  rows.push(["Total", model.totalProfit]);
  document.querySelector("#overviewMonthlyProfit").replaceChildren(...rows.map(([name, amount]) => {
    const row = document.createElement("div");
    const label = document.createElement("dt");
    const value = document.createElement("dd");
    label.textContent = name;
    value.textContent = formatWholeAmount(amount);
    if (amount < 0) value.style.color = "#b42318";
    if (name === "Total") value.style.fontWeight = "700";
    row.append(label, value);
    return row;
  }));
}

function renderConfirmedProfitChart() {
  const model = dailyConfirmedProfit(depositHistoryYear, depositHistoryMonth, document.querySelector("#confirmedProfitCurrency").value);
  const monthlyDetail = document.querySelector("#confirmedProfitMonthlyDetail");
  const monthStart = new Date(depositHistoryYear, depositHistoryMonth - 1, 1);
  renderForecastAmounts(monthlyDetail, monthStart, "Monthly Realized Profit & Loss", model.totalProfit,
    CONFIRMED_PROFIT_SERIES.map(series => series.name), CONFIRMED_PROFIT_SERIES.map(series => model.totals[series.key]), formatWholeAmount, name => name);
  monthlyDetail.querySelector("caption").textContent = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short" }).format(monthStart) + " — Monthly Realized Profit & Loss";
  monthlyDetail.querySelectorAll("tbody tr").forEach((row, index) => {
    const amount = index ? model.totals[CONFIRMED_PROFIT_SERIES[index - 1].key] : model.totalProfit;
    if (amount < 0) row.querySelector("td").style.color = "#b42318";
  });
  const canvas = document.querySelector("#confirmedProfitChart"), ctx = canvas.getContext("2d");
  const width = Math.max(700, canvas.parentElement.clientWidth), height = 330, ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio; canvas.height = height * ratio; canvas.style.width = width + "px"; canvas.style.height = height + "px"; ctx.scale(ratio, ratio);
  const left = 100, right = width - 90, top = 24, bottom = 280, plotWidth = right - left, plotHeight = bottom - top, step = plotWidth / model.days.length;
  const positive = day => Object.values(day.values).reduce((sum, value) => sum + Math.max(0, value), 0);
  const negative = day => Object.values(day.values).reduce((sum, value) => sum + Math.min(0, value), 0);
  const low = Math.min(0, ...model.days.map(negative)), high = Math.max(1, ...model.days.map(positive));
  const min = low < 0 ? low * 1.1 : 0, max = high * 1.1, yFor = value => top + (max - value) / (max - min) * plotHeight;
  const cumulativeLow = Math.min(0, ...model.days.map(day => day.cumulativeProfit));
  const cumulativeHigh = Math.max(1, ...model.days.map(day => day.cumulativeProfit));
  const cumulativeMin = cumulativeLow < 0 ? cumulativeLow * 1.1 : 0, cumulativeMax = cumulativeHigh * 1.1;
  const yCumulative = value => top + (cumulativeMax - value) / (cumulativeMax - cumulativeMin) * plotHeight;
  const label = (text, x, lineY, color) => {
    const y = Math.max(top + 13, Math.min(bottom - 4, lineY - 6)), size = ctx.measureText(text).width;
    ctx.fillStyle = "rgba(255,255,255,.95)"; ctx.fillRect(x - 2, y - 12, size + 4, 16); ctx.fillStyle = color; ctx.fillText(text, x, y);
  };
  const draw = selected => {
    ctx.clearRect(0, 0, width, height); ctx.font = "12px -apple-system,BlinkMacSystemFont,sans-serif"; ctx.lineWidth = 1;
    for (let index = 0; index <= 4; index++) {
      const value = min + (max - min) * index / 4, y = yFor(value);
      ctx.strokeStyle = "#dfe6f0"; ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      ctx.fillStyle = "#667085"; ctx.fillText(formatWholeAmount(value), 2, y + 4);
      ctx.fillStyle = "#6941c6"; const amount = cumulativeMin + (cumulativeMax - cumulativeMin) * index / 4;
      ctx.fillText(Math.abs(amount) < 100000 ? formatWholeAmount(amount) : formatCompactYen(amount), right + 7, yCumulative(amount) + 4);
    }
    model.days.forEach((day, index) => {
      let plus = 0, minus = 0; ctx.globalAlpha = index === selected ? 1 : 0.3;
      CONFIRMED_PROFIT_SERIES.forEach(series => {
        const value = day.values[series.key], base = value >= 0 ? plus : minus;
        ctx.fillStyle = series.color;
        ctx.fillRect(left + index * step + 1, Math.min(yFor(base), yFor(base + value)), step - 2, Math.abs(yFor(base + value) - yFor(base)));
        if (value >= 0) plus += value; else minus += value;
      });
      ctx.globalAlpha = 1;
      if ([0, 5, 10, 15, 20, 25, model.days.length - 1].includes(index)) { ctx.fillStyle = "#667085"; ctx.fillText(formatDate(day.date), left + index * step - 3, 310); }
    });
    ctx.strokeStyle = "#98a2b3"; ctx.beginPath(); ctx.moveTo(left, yFor(0)); ctx.lineTo(right, yFor(0)); ctx.stroke();
    const horizontal = (value, y, color) => { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.moveTo(left, y(value)); ctx.lineTo(right, y(value)); ctx.stroke(); ctx.setLineDash([]); };
    horizontal(model.averageProfit, yFor, "#344054");
    ctx.strokeStyle = "#6941c6"; ctx.lineWidth = 2.5; ctx.beginPath();
    model.days.forEach((day, index) => { const x = left + (index + 0.5) * step, y = yCumulative(day.cumulativeProfit); if (index) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
    ctx.fillStyle = "#6941c6"; model.days.forEach((day, index) => { ctx.beginPath(); ctx.arc(left + (index + 0.5) * step, yCumulative(day.cumulativeProfit), 2, 0, Math.PI * 2); ctx.fill(); });
    ctx.strokeStyle = "#172033"; ctx.lineWidth = 2; ctx.strokeRect(left + selected * step, top, step, plotHeight); ctx.lineWidth = 1;
    label("Average Daily P&L " + formatWholeAmount(model.averageProfit), left + 5, yFor(model.averageProfit), "#344054");
    ctx.fillStyle = "#172033"; ctx.fillText("Selected " + formatDate(model.days[selected].date), Math.min(left + selected * step, right - 75), 14); ctx.fillStyle = "#6941c6"; ctx.fillText("Cumulative P&L", right + 7, 14);
    canvas.dataset.averageProfit = String(model.averageProfit); canvas.dataset.totalProfit = String(model.totalProfit); canvas.dataset.cumulativeProfit = String(model.days[selected].cumulativeProfit);
    canvas.setAttribute("aria-label", "Daily Realized P&L — Selected Date: " + profitDateValue(model.days[selected].date));
  };
  const legend = document.querySelector("#confirmedProfitLegend"); legend.replaceChildren();
  [...CONFIRMED_PROFIT_SERIES, { name: "Cumulative P&L (Month-to-Date, Right Axis)", color: "#6941c6", line: true }, { name: "Average Daily P&L (Left Axis)", color: "#344054", dashed: true }].forEach(series => { const item = document.createElement("span"), swatch = document.createElement("i"); if (series.line || series.dashed) swatch.style.cssText = "width:22px;height:0;border-radius:0;border-top:2px " + (series.dashed ? "dashed " : "solid ") + series.color; else swatch.style.backgroundColor = series.color; item.append(swatch, document.createTextNode(series.name)); legend.appendChild(item); });
  document.querySelector("#confirmedProfitAverage").textContent = "Monthly Average Daily P&L: " + formatWholeAmount(model.averageProfit) + " | Monthly Total P&L: " + formatWholeAmount(model.totalProfit);
  const selector = document.querySelector("#confirmedProfitDate"), previous = historySelectedDate || selector.value;
  selector.replaceChildren(...model.days.map(day => new Option(formatDate(day.date), profitDateValue(day.date)))); if (model.days.some(day => profitDateValue(day.date) === previous)) selector.value = previous;
  const detail = (reveal = false) => {
    const index = selector.selectedIndex, day = model.days[index]; draw(index); if (reveal) revealForecastDay(canvas, left + (index + 0.5) * step, width);
    const container = document.querySelector("#confirmedProfitDetail");
    renderForecastAmounts(container, day.date, "Daily Realized Profit & Loss", day.total, CONFIRMED_PROFIT_SERIES.map(series => series.name), CONFIRMED_PROFIT_SERIES.map(series => day.values[series.key]), formatWholeAmount);
    container.querySelectorAll("tbody tr").forEach((row, index) => { if (index) row.querySelector("th").textContent = CONFIRMED_PROFIT_SERIES[index - 1].name; if ((index ? day.values[CONFIRMED_PROFIT_SERIES[index - 1].key] : day.total) < 0) row.querySelector("td").style.color = "#b42318"; });
    const row = document.createElement("tr"), th = document.createElement("th"), td = document.createElement("td"); th.scope = "row"; th.textContent = "Cumulative P&L (Month-to-Date)"; td.id = "confirmedCumulativeProfit"; td.textContent = formatWholeAmount(day.cumulativeProfit); if (day.cumulativeProfit < 0) td.style.color = "#b42318"; row.append(th, td); container.querySelector("tbody").appendChild(row);
  };
  selector.onchange = () => selectHistoryDate(selector.id, selector.value, true); detail(); bindForecastDateSelection(canvas, selector, { left, width: plotWidth, top, bottom, coordinateHeight: height }, width, detail);
}

function renderProfitChart() {
  renderConfirmedProfitChart();
  // Keep the controls below the chart even if older markup is restored.
  const chartShell = els.profitChart.closest(".chart-shell");
  const dateControls = document.querySelector(".profit-date-controls");
  const dateHelp = document.querySelector(".profit-date-help");
  if (chartShell && dateControls && chartShell.nextElementSibling !== dateControls) chartShell.after(dateControls);
  if (dateControls && dateHelp && dateControls.nextElementSibling !== dateHelp) dateControls.after(dateHelp);
  renderMonthlyProfit();
  renderMonthlyOperatingYield();
  renderProfitSeriesControls();
  const seriesList = selectedProfitSeries();
  const today = dateAtMidnight(new Date());
  const yearSelect = document.querySelector("#profitYear");
  yearSelect.replaceChildren(...availableProfitYears(today).map(year => new Option(`${year}`, String(year))));
  yearSelect.value = String(profitYear);
  document.querySelector("#profitMonth").value = String(profitMonth);
  const period = profitDisplayPeriod(profitYear, profitMonth);
  document.querySelector("#profitPeriod").textContent = `${formatDate(period.start)}–${formatDate(period.end)} (Year-to-Date)`;
  const canvas = els.profitChart;
  const ctx = canvas.getContext("2d");
  const width = Math.max(320, canvas.parentElement.clientWidth);
  const height = 320;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);

  const padding = { left: width < 500 ? 64 : 88, right: 20, top: 20, bottom: 44 };
  const yearStart = period.start;
  const yearEnd = period.end;
  const totalDays = Math.max(1, diffDays(yearStart, yearEnd));
  const points = profitChartPoints(new Date(profitYear, 0, 1), yearEnd, today).filter(point => point.date >= yearStart).map(point => {
    const filtered = filterProfitPoint(point);
    return { ...filtered, stack: stackProfitValues(filtered.values, seriesList) };
  });
  const actualPoints = points.filter(point => point.date <= today);
  const forecastPoints = points.filter(point => point.date >= today);
  const high = Math.max(...points.map(point => point.stack.positive), 1);
  const low = Math.min(...points.map(point => point.stack.negative), 0);
  const rawStep = (high - low) / 6;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = Math.max(1, [1, 2, 2.5, 5, 10].find(value => value >= rawStep / magnitude) * magnitude);
  const max = Math.ceil(high / step) * step;
  const min = Math.floor(low / step) * step;
  const range = max - min;
  const plotW = width - padding.left - padding.right;
  const plotH = height - padding.top - padding.bottom;
  const xFor = date => padding.left + plotW * diffDays(yearStart, date) / totalDays;
  const yFor = value => padding.top + plotH * (1 - (value - min) / range);

  ctx.font = "12px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.fillStyle = "#667085";
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  const tickCount = Math.round(range / step);
  for (let i = 0; i <= tickCount; i++) {
    const value = max - step * i;
    const y = yFor(value);
    ctx.beginPath(); ctx.moveTo(padding.left, y); ctx.lineTo(width - padding.right, y); ctx.stroke();
    ctx.fillText(width < 600 ? formatCompactYen(value) : formatYen(value), 4, y + 4);
  }

  const drawBand = (linePoints, series, side, opacity) => {
    if (!linePoints.length) return;
    ctx.beginPath();
    linePoints.forEach((point, index) => {
      const x = xFor(point.date), y = yFor(point.stack.bands[series.key][side].top);
      if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    for (let index = linePoints.length - 1; index >= 0; index--) {
      const point = linePoints[index];
      ctx.lineTo(xFor(point.date), yFor(point.stack.bands[series.key][side].bottom));
    }
    ctx.closePath(); ctx.fillStyle = series.color; ctx.globalAlpha = opacity; ctx.fill(); ctx.globalAlpha = 1;
  };
  seriesList.forEach(series => {
    ["positive", "negative"].forEach(side => {
      drawBand(actualPoints, series, side, 0.78);
      drawBand(forecastPoints, series, side, 0.28);
    });
  });

  ctx.strokeStyle = "#98a2b3"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(padding.left, yFor(0)); ctx.lineTo(width - padding.right, yFor(0)); ctx.stroke();
  const drawTotal = (linePoints, forecast = false) => {
    if (!linePoints.length) return;
    ctx.strokeStyle = "#172033"; ctx.lineWidth = 2.5; ctx.setLineDash(forecast ? [7, 5] : []); ctx.beginPath();
    linePoints.forEach((point, index) => {
      if (index === 0) ctx.moveTo(xFor(point.date), yFor(point.value)); else ctx.lineTo(xFor(point.date), yFor(point.value));
    });
    ctx.stroke(); ctx.setLineDash([]);
  };
  drawTotal(actualPoints); drawTotal(forecastPoints, true);

  if (today >= yearStart && today <= yearEnd) {
    const todayX = xFor(today);
    ctx.strokeStyle = "#667085"; ctx.lineWidth = 1; ctx.setLineDash([3, 4]);
    ctx.beginPath(); ctx.moveTo(todayX, padding.top); ctx.lineTo(todayX, height - padding.bottom); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = "#526174";
    ctx.fillText("Today", Math.min(width - padding.right - 26, todayX + 4), padding.top + 12);
  }
  ctx.fillStyle = "#667085";
  const ticks = profitMonth
    ? (width < 500 ? [yearStart, addDays(yearStart, Math.floor(totalDays / 2)), yearEnd] : [0, 0.25, 0.5, 0.75, 1].map(portion => addDays(yearStart, Math.round(totalDays * portion))))
    : width < 500 ? [yearStart, new Date(profitYear, 6, 1), yearEnd] : [yearStart, new Date(profitYear, 3, 1), new Date(profitYear, 6, 1), new Date(profitYear, 9, 1), yearEnd];
  ticks.forEach(date => {
    const label = formatDate(date), labelWidth = ctx.measureText(label).width;
    ctx.fillText(label, Math.min(width - labelWidth - 4, Math.max(padding.left, xFor(date) - labelWidth / 2)), height - 16);
  });

  if (!seriesList.length) {
    ctx.fillStyle = "#667085";
    ctx.textAlign = "center";
    ctx.fillText("Select P&L categories to display", padding.left + plotW / 2, padding.top + plotH / 2);
    ctx.textAlign = "start";
  }
  const legend = document.querySelector("#profitLegend");
  legend.replaceChildren();
  [...seriesList, { key: "total", label: "Selected P&L Total (Black Line)", color: "#172033" }].forEach(series => {
    const item = document.createElement("div"); item.className = "profit-legend-item";
    const label = document.createElement("span"); label.textContent = series.label;
    label.style.setProperty("--series-color", series.color);
    const amount = document.createElement("strong"); amount.id = series.key === "total" ? "profitPointTotal" : `profitDetail-${series.key}`;
    item.append(label, amount); legend.appendChild(item);
  });
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = canvas.width; baseCanvas.height = canvas.height;
  baseCanvas.getContext("2d").drawImage(canvas, 0, 0);
  profitChartModel = { points, today, width, height, padding, plotW, plotH, min, max, baseCanvas, series: seriesList };
  const resolvedDate = resolveProfitDetailDate(profitDetailDate, profitYear, today);
  const selectedDate = new Date(Math.max(yearStart, Math.min(yearEnd, resolvedDate)));
  showProfitPoint(diffDays(yearStart, selectedDate));
  const yearEndProfit = points[points.length - 1].value;
  const breakdown = document.querySelector("#profitBreakdown");
  const endLabel = profitMonth ? formatDate(yearEnd) : "Dec 31";
  if (yearEnd < today) breakdown.textContent = endLabel + " Cumulative: " + formatYen(yearEndProfit) + " (Actual)";
  else if (yearStart > today) breakdown.textContent = endLabel + " Cumulative Forecast: " + formatYen(yearEndProfit);
  else breakdown.textContent = "Through Today: " + formatYen(points[diffDays(yearStart, today)].value) + " | " + endLabel + " Cumulative Forecast: " + formatYen(yearEndProfit);
}

function applyManualUsdRate() {
  const rate = Number(els.manualUsdRate.value);
  if (!Number.isFinite(rate) || rate <= 0) {
    alert("Enter a valid current USDJPY rate.");
    return;
  }
  const foreign = foreignDeposits();
  if (!foreign.length) {
    alert("No active USD deposits are registered.");
    return;
  }
  const today = dateAtMidnight(new Date());
  const now = new Date().toISOString();
  state.deposits = state.deposits.map(d => d.currency !== SUPPORTED_FOREIGN_CURRENCY || !isHeldOn(d, today) || (selectedOwnerId !== "all" && d.ownerId !== selectedOwnerId) ? d : normalizeDeposit({
    ...d,
    fxRate: rate,
    fxUpdatedAt: now,
  }));
  saveDeposits();
  render();
}

function render() {
  renderOwnerControls();
  renderFxLedger();
  renderSavingsLedger();
  renderSurplusFunds();
  renderSummary();
  renderDeposits();
  renderYieldChart();
  renderChart();
  renderProfitChart();
}

function depositHistoryNames(field, bankName = "") {
  return [...new Set(state.deposits
    .filter(deposit => field !== "productName" || !bankName.trim() || String(deposit.bankName || "").trim() === bankName.trim())
    .map(deposit => String(deposit[field] || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "en"));
}

function renderDepositHistory() {
  const bank = document.querySelector("#bankName").value;
  for (const [selectId, field, placeholder] of [["bankHistory", "bankName", "Choose a Previous Bank"], ["productHistory", "productName", "Choose a Previous Product"]]) {
    const select = document.querySelector("#" + selectId);
    const names = depositHistoryNames(field, bank);
    select.replaceChildren(new Option(names.length ? placeholder : "No Previous Entries — Type a New Name", ""), ...names.map(name => new Option(name, name)));
    const value = document.querySelector("#" + field).value;
    select.value = names.includes(value) ? value : "";
    select.disabled = names.length === 0;
  }
}

function maturityDateForTerm(startValue, months) {
  const start = dateAtMidnight(startValue);
  if (!Number.isFinite(start.getTime()) || !Number.isInteger(months) || months < 1 || months > 12) return "";
  const target = new Date(start.getFullYear(), start.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(start.getDate(), lastDay));
  return profitDateValue(target);
}

function suggestedTermMonths(deposit) {
  if (Number.isInteger(Number(deposit.termMonths)) && Number(deposit.termMonths) >= 1 && Number(deposit.termMonths) <= 12) return Number(deposit.termMonths);
  for (let months = 1; months <= 12; months++) {
    if (maturityDateForTerm(deposit.startDate, months) === deposit.maturityDate) return months;
  }
  return 1;
}

function updateMaturityFromTerm() {
  const maturity = maturityDateForTerm(document.querySelector("#startDate").value, Number(document.querySelector("#termMonths").value));
  if (maturity) document.querySelector("#maturityDate").value = maturity;
}

function openDialog(deposit = null) {
  els.form.reset();
  document.querySelector("#termMonths").value = "1";
  document.querySelector("#ownerId").value = selectedOwnerId === "all" ? DEFAULT_OWNER_ID : selectedOwnerId;
  document.querySelector("#taxRate").value = "20.315";
  document.querySelector("#dayBasis").value = "365";
  document.querySelector("#currency").value = "JPY";
  document.querySelector("#initialFxRate").value = "1";
  document.querySelector("#fxRate").value = "1";
  document.querySelector("#interestReceiptFxRate").value = "1";
  document.querySelector("#conversionFxRate").value = "1";
  document.querySelector("#afterMaturity").value = "close";

  if (deposit) {
    els.dialogTitle.textContent = "Edit Term Deposit";
    document.querySelector("#depositId").value = deposit.id;
    Object.entries(deposit).forEach(([key,value]) => {
      const el = document.querySelector(`#${key}`);
      if (el) el.value = value;
    });
    if (deposit.currency !== "JPY") {
      if (Number(deposit.interestReceiptFxRate) <= 0) document.querySelector("#interestReceiptFxRate").value = "";
      if (Number(deposit.conversionFxRate) <= 0) document.querySelector("#conversionFxRate").value = "";
    }
    document.querySelector("#termMonths").value = String(suggestedTermMonths(deposit));
  } else {
    els.dialogTitle.textContent = "New Term Deposit";
    document.querySelector("#depositId").value = "";
    const today = dateAtMidnight(new Date());
    document.querySelector("#startDate").value = profitDateValue(today);
    updateMaturityFromTerm();
  }
  renderDepositHistory();
  els.dialog.showModal();
}

// Explicit allowlist: never export unrelated same-origin browser storage.
const BACKUP_STORAGE_KEYS = [STORAGE_KEY, OWNERS_STORAGE_KEY, OWNER_SETTINGS_KEY,
  FX_LEDGER_STORAGE_KEY, SAVINGS_LEDGER_STORAGE_KEY, SURPLUS_STORAGE_KEY, FX_HEDGE_STORAGE_KEY,
  "term-deposit-selected-owner-v1", "term-deposit-profit-year-v1", PROFIT_SELECTION_KEY, YIELD_CURRENCY_STORAGE_KEY];

function createFullBackup() {
  const storage = Object.fromEntries(BACKUP_STORAGE_KEYS.map(key => [key, localStorage.getItem(key)]));
  // Include initialized/migrated data even if it has not yet been written to storage.
  storage[STORAGE_KEY] = JSON.stringify(state.deposits);
  storage[OWNERS_STORAGE_KEY] = JSON.stringify(owners);
  storage[OWNER_SETTINGS_KEY] = JSON.stringify(ownerSettings);
  storage[FX_LEDGER_STORAGE_KEY] = JSON.stringify(fxLedger);
  storage[SAVINGS_LEDGER_STORAGE_KEY] = JSON.stringify(savingsLedger);
  storage["term-deposit-selected-owner-v1"] = selectedOwnerId;
  storage["term-deposit-profit-year-v1"] = String(profitYear);
  storage[PROFIT_SELECTION_KEY] = JSON.stringify([...selectedProfitKeys]);
  storage[YIELD_CURRENCY_STORAGE_KEY] = yieldCurrency;
  return { format: "term-deposit-dashboard-backup", version: 1, exportedAt: new Date().toISOString(), storage };
}

function validateFullBackup(backup) {
  const invalid = () => { throw new Error("Invalid backup format or contents. Choose a supported full-data JSON backup."); };
  const record = value => value !== null && typeof value === "object" && !Array.isArray(value);
  if (!record(backup) || backup.format !== "term-deposit-dashboard-backup" || backup.version !== 1 || !record(backup.storage)) invalid();
  const storage = backup.storage;
  if (Object.keys(storage).length !== BACKUP_STORAGE_KEYS.length || BACKUP_STORAGE_KEYS.some(key => !Object.hasOwn(storage, key) || (storage[key] !== null && typeof storage[key] !== "string"))) invalid();
  const read = key => { try { return JSON.parse(storage[key]); } catch { invalid(); } };
  const finite = value => typeof value === "number" && Number.isFinite(value);
  const list = value => Array.isArray(value) && value.every(item => record(item) && typeof item.id === "string" && item.id && !["__proto__", "constructor", "prototype", "all"].includes(item.id) && typeof item.name === "string") && new Set(value.map(item => item.id)).size === value.length;
  const savedOwners = read(OWNERS_STORAGE_KEY);
  if (!list(savedOwners) || !savedOwners.some(owner => owner.id === DEFAULT_OWNER_ID)) invalid();
  const ownerIds = new Set(savedOwners.map(owner => owner.id));
  const deposits = read(STORAGE_KEY);
  if (!Array.isArray(deposits)) invalid();
  const validDate = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(dateAtMidnight(value).getTime()) && profitDateValue(dateAtMidnight(value)) === value;
  deposits.forEach(d => {
    if (!record(d) || typeof d.id !== "string" || !ownerIds.has(d.ownerId) || typeof d.currency !== "string" || !validDate(d.startDate) || !validDate(d.maturityDate) || d.startDate >= d.maturityDate) invalid();
    ["principal", "annualRate", "dayBasis", "taxRate", "initialFxRate", "fxRate", "interestReceiptFxRate", "conversionFxRate"].forEach(key => { if (!finite(d[key])) invalid(); });
    if (d.principal < 0 || d.dayBasis <= 0) invalid();
    if (d.termMonths !== undefined && (!Number.isInteger(d.termMonths) || d.termMonths < 1 || d.termMonths > 12)) invalid();
  });
  const settings = read(OWNER_SETTINGS_KEY);
  if (!record(settings)) invalid();
  Object.entries(settings).forEach(([id, value]) => {
    if (!ownerIds.has(id) || !record(value)) invalid();
    if (value.surplusFunds && (!record(value.surplusFunds) || !finite(value.surplusFunds.amount) || !finite(value.surplusFunds.annualRate))) invalid();
    if (value.fxHedge && (!record(value.fxHedge) || !finite(value.fxHedge.settledProfit) || !finite(value.fxHedge.unsettledProfit))) invalid();
  });
  const validateLedger = (key, names, amounts) => {
    const ledger = read(key);
    if (!record(ledger) || ledger.version !== 1 || !list(ledger[names]) || !record(ledger.byOwner)) invalid();
    const ids = new Set(ledger[names].map(item => item.id));
    Object.entries(ledger.byOwner).forEach(([ownerId, value]) => {
      if (!ownerIds.has(ownerId) || !record(value) || !record(value[amounts])) invalid();
      Object.entries(value[amounts]).forEach(([month, cells]) => {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || Number(month.slice(0, 4)) < 2026 || !record(cells)) invalid();
        Object.entries(cells).forEach(([id, amount]) => { if (!ids.has(id) || !finite(amount)) invalid(); });
      });
      if (key === FX_LEDGER_STORAGE_KEY && value.marginSimulator !== undefined) {
        if (!record(value.marginSimulator)) invalid();
        Object.entries(value.marginSimulator).forEach(([field, amount]) => {
          if (!MARGIN_SIMULATOR_FIELDS.includes(field) || !finite(amount) || (field === "positionUsd" && amount < 0) || (["currentRate", "shockRate", "marginPercent", "closeoutPercent"].includes(field) && amount <= 0) || (field === "marginPercent" && amount > 100)) invalid();
        });
      }
      if (key === FX_LEDGER_STORAGE_KEY && value.principalUsd !== undefined && (!finite(value.principalUsd) || value.principalUsd < 0)) invalid();
      if (key === FX_LEDGER_STORAGE_KEY && (!finite(value.legacyRealized) || !finite(value.unrealized) || typeof value.updatedAt !== "string")) invalid();
    });
    return ledger;
  };
  const fx = validateLedger(FX_LEDGER_STORAGE_KEY, "companies", "realized");
  const savings = validateLedger(SAVINGS_LEDGER_STORAGE_KEY, "banks", "interest");
  for (const [key, fields] of [[SURPLUS_STORAGE_KEY, ["amount", "annualRate"]], [FX_HEDGE_STORAGE_KEY, ["settledProfit", "unsettledProfit"]]]) {
    if (storage[key] !== null) { const value = read(key); if (!record(value) || fields.some(field => !finite(value[field]))) invalid(); }
  }
  if (storage["term-deposit-selected-owner-v1"] !== "all" && !ownerIds.has(storage["term-deposit-selected-owner-v1"])) invalid();
  const year = Number(storage["term-deposit-profit-year-v1"]);
  if (!Number.isInteger(year) || year < 1000 || year > 9999 || !["all", "JPY", "USD"].includes(storage[YIELD_CURRENCY_STORAGE_KEY])) invalid();
  const selection = read(PROFIT_SELECTION_KEY);
  if (!Array.isArray(selection) || selection.some(key => !PROFIT_SERIES.some(series => series.key === key))) invalid();
  return { owners: savedOwners.length, deposits: deposits.length, companies: fx.companies.length, banks: savings.banks.length };
}

function restoreFullBackup(backup) {
  validateFullBackup(backup);
  const previous = BACKUP_STORAGE_KEYS.map(key => [key, localStorage.getItem(key)]);
  try {
    BACKUP_STORAGE_KEYS.forEach(key => {
      if (backup.storage[key] === null) localStorage.removeItem(key);
      else localStorage.setItem(key, backup.storage[key]);
    });
  } catch (error) {
    // Remove partially written data first, allowing rollback when quota is full.
    BACKUP_STORAGE_KEYS.forEach(key => localStorage.removeItem(key));
    previous.forEach(([key, value]) => { if (value !== null) localStorage.setItem(key, value); });
    throw new Error("Restore was rolled back because data could not be saved. Check available device storage.");
  }
}

function downloadFullBackup() {
  const backup = createFullBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a"); link.href = url;
  link.download = `term-deposit-dashboard-all-${profitDateValue(new Date())}.json`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  document.querySelector("#backupStatus").textContent = "All data for all owners has been exported. Keep the downloaded JSON file as your backup.";
}

async function importFullBackup(event) {
  const input = event.target, file = input.files[0];
  if (!file) return;
  const status = document.querySelector("#backupStatus");
  try {
    const backup = JSON.parse((await file.text()).replace(/^\ufeff/, ""));
    const counts = validateFullBackup(backup);
    if (!confirm(`Restore all data?\nOwners: ${counts.owners}; Term deposits: ${counts.deposits}; FX brokers: ${counts.companies}; Savings banks: ${counts.banks}\nThis replaces every owner’s data, including FX P&L, savings interest, surplus funds and display settings. Export All Data first if you need a backup of the current data.`)) {
      status.textContent = "Restore canceled. No data was changed."; return;
    }
    restoreFullBackup(backup);
    window.location.reload();
  } catch (error) {
    status.textContent = `Restore failed. ${error instanceof SyntaxError ? "Check the contents of the JSON file." : error.message}`;
  } finally { input.value = ""; }
}

els.form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.querySelector("#depositId").value || crypto.randomUUID();
  const deposit = {
    id,
    ownerId: document.querySelector("#ownerId").value,
    bankName: document.querySelector("#bankName").value.trim(),
    productName: document.querySelector("#productName").value.trim(),
    currency: document.querySelector("#currency").value,
    principal: Number(document.querySelector("#principal").value),
    annualRate: Number(document.querySelector("#annualRate").value),
    startDate: document.querySelector("#startDate").value,
    maturityDate: document.querySelector("#maturityDate").value,
    termMonths: Number(document.querySelector("#termMonths").value),
    dayBasis: Number(document.querySelector("#dayBasis").value),
    taxRate: Number(document.querySelector("#taxRate").value),
    initialFxRate: Number(document.querySelector("#initialFxRate").value),
    fxRate: Number(document.querySelector("#fxRate").value),
    interestReceiptFxRate: Number(document.querySelector("#interestReceiptFxRate").value) || 0,
    conversionFxRate: Number(document.querySelector("#conversionFxRate").value) || 0,
    afterMaturity: document.querySelector("#afterMaturity").value,
  };

  if (dateAtMidnight(deposit.maturityDate) <= dateAtMidnight(deposit.startDate)) {
    alert("The maturity date must be after the deposit date.");
    return;
  }
  if (deposit.currency === "JPY") {
    deposit.initialFxRate = 1;
    deposit.fxRate = 1;
    deposit.interestReceiptFxRate = 1;
    deposit.conversionFxRate = 1;
  }

  const index = state.deposits.findIndex(d => d.id === id);
  if (index >= 0) state.deposits[index] = normalizeDeposit({...state.deposits[index], ...deposit});
  else state.deposits.push(normalizeDeposit(deposit));

  saveDeposits();
  els.dialog.close();
  render();
});

els.add.addEventListener("click", () => openDialog());
els.close.addEventListener("click", () => els.dialog.close());
els.cancel.addEventListener("click", () => els.dialog.close());
els.dailyInterestCurrency.addEventListener("change", e => {
  renderChart();
});
els.applyFxRate.addEventListener("click", applyManualUsdRate);
els.fxSettledProfit.addEventListener("input", () => {
  if (selectedOwnerId === "all") return;
  handleFxAmountInput(els.fxSettledProfit, value => {
    fxOwnerData(selectedOwnerId, true).legacyRealized = value;
    saveFxLedger();
  });
});
els.fxUnsettledProfit.addEventListener("input", () => {
  if (selectedOwnerId === "all") return;
  handleFxAmountInput(els.fxUnsettledProfit, value => {
    const data = fxOwnerData(selectedOwnerId, true);
    data.unrealized = value;
    data.updatedAt = new Date().toISOString();
    saveFxLedger();
    document.querySelector("#fxUnrealizedUpdatedAt").textContent = `Last updated: ${new Date(data.updatedAt).toLocaleString("en-US")}`;
  });
});
[els.surplusAmount, els.surplusAnnualRate].forEach(input => {
  input.addEventListener("input", () => {
    const parsedAmount = parseFxAmount(els.surplusAmount.value);
    const invalid = parsedAmount === null || parsedAmount < 0;
    els.surplusAmount.setAttribute("aria-invalid", invalid ? "true" : "false");
    if (invalid) return;
    state.surplusFunds = {
      amount: Math.trunc(parsedAmount),
      annualRate: Math.max(0, Number(els.surplusAnnualRate.value) || 0),
    };
    saveSurplusFunds();
    renderSurplusFunds();
  });
});
els.clearSurplus.addEventListener("click", () => {
  state.surplusFunds = { amount: 0, annualRate: 0 };
  saveSurplusFunds();
  els.surplusAmount.value = "";
  els.surplusAnnualRate.value = "";
  renderSurplusFunds();
});
document.querySelector("#currency").addEventListener("change", e => {
  if (e.target.value === "JPY") {
    document.querySelector("#initialFxRate").value = "1";
    document.querySelector("#fxRate").value = "1";
    document.querySelector("#interestReceiptFxRate").value = "1";
    document.querySelector("#conversionFxRate").value = "1";
  } else {
    if (document.querySelector("#initialFxRate").value === "1") document.querySelector("#initialFxRate").value = "";
    if (document.querySelector("#fxRate").value === "1") document.querySelector("#fxRate").value = "";
    if (document.querySelector("#interestReceiptFxRate").value === "1") document.querySelector("#interestReceiptFxRate").value = "";
    if (document.querySelector("#conversionFxRate").value === "1") document.querySelector("#conversionFxRate").value = "";
  }
});

els.export.addEventListener("click", () => {
  const headers = ["id","ownerId","ownerName","bankName","productName","currency","principal","annualRate","startDate","maturityDate","termMonths","dayBasis","taxRate","initialFxRate","fxRate","interestReceiptFxRate","conversionFxRate","afterMaturity","fxUpdatedAt"];
  const lines = [headers.join(",")].concat(state.deposits.map(d =>
    headers.map(h => `"${String(h === "ownerName" ? ownerName(d.ownerId) : d[h] ?? "").replaceAll('"','""')}"`).join(",")
  ));
  const blob = new Blob(["\ufeff" + lines.join("\n")], {type:"text/csv;charset=utf-8"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `term-deposits-${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

els.importInput.addEventListener("change", async e => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  const rows = parseCSV(text.replace(/^\ufeff/,""));
  if (rows.length < 2) return alert("Check the CSV file contents.");
  const headers = rows[0];
  const imported = rows.slice(1).filter(r => r.some(Boolean)).map(row => {
    const obj = {};
    headers.forEach((h,i) => obj[h] = row[i]);
    obj.principal = Number(obj.principal);
    obj.annualRate = Number(obj.annualRate);
    obj.dayBasis = Number(obj.dayBasis);
    obj.taxRate = Number(obj.taxRate);
    obj.initialFxRate = Number(obj.initialFxRate || obj.fxRate || 1);
    obj.fxRate = Number(obj.fxRate);
    obj.interestReceiptFxRate = Number(obj.interestReceiptFxRate || 0);
    obj.conversionFxRate = Number(obj.conversionFxRate || 0);
    if (obj.termMonths !== undefined && obj.termMonths !== "") obj.termMonths = Number(obj.termMonths);
    else delete obj.termMonths;
    if (obj.termMonths !== undefined && (!Number.isInteger(obj.termMonths) || obj.termMonths < 1 || obj.termMonths > 12)) delete obj.termMonths;
    obj.id = obj.id || crypto.randomUUID();
    if (obj.ownerName) {
      let owner = owners.find(o => o.name === obj.ownerName);
      if (!owner) {
        owner = { id: crypto.randomUUID(), name: obj.ownerName };
        owners.push(owner);
      }
      obj.ownerId = owner.id;
    }
    return normalizeDeposit(obj);
  });
  localStorage.setItem(OWNERS_STORAGE_KEY, JSON.stringify(owners));
  state.deposits = imported;
  saveDeposits();
  render();
  e.target.value = "";
});

function parseCSV(text) {
  const rows = [];
  let row = [], value = "", quoted = false;
  for (let i=0;i<text.length;i++) {
    const c = text[i], next = text[i+1];
    if (c === '"' && quoted && next === '"') { value += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === "," && !quoted) { row.push(value); value = ""; }
    else if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && next === "\n") i++;
      row.push(value); rows.push(row); row = []; value = "";
    } else value += c;
  }
  if (value.length || row.length) { row.push(value); rows.push(row); }
  return rows;
}

function renderVisibleCharts() {
  if (currentView === "dashboard") renderYieldChart();
  if (currentView === "details") { renderChart(); renderProfitChart(); }
}

window.addEventListener("resize", renderVisibleCharts);
window.addEventListener("hashchange", applyView);

formatSurplusAmount();
els.surplusAnnualRate.value = state.surplusFunds.annualRate || "";
els.fxSettledProfit.value = fxLegacyTotal() || "";
els.fxUnsettledProfit.value = state.fxHedge.unsettledProfit || "";
saveFxLedger();
render();
applyView();

document.querySelector("#ownerSelector").addEventListener("change", event => {
  selectedOwnerId = event.target.value;
  localStorage.setItem("term-deposit-selected-owner-v1", selectedOwnerId);
  syncScopedInputs();
  render();
});
document.querySelector("#addOwnerButton").addEventListener("click", () => {
  const name = prompt("Enter the deposit owner’s name (e.g. Parent or Partner).")?.trim();
  if (!name) return;
  if (owners.some(o => o.name === name)) return alert("An owner with that name already exists.");
  const owner = { id: crypto.randomUUID(), name };
  owners.push(owner);
  localStorage.setItem(OWNERS_STORAGE_KEY, JSON.stringify(owners));
  selectedOwnerId = owner.id;
  localStorage.setItem("term-deposit-selected-owner-v1", selectedOwnerId);
  syncScopedInputs();
  render();
});
document.querySelector("#renameOwnerButton").addEventListener("click", () => {
  if (selectedOwnerId === "all") return;
  const owner = owners.find(o => o.id === selectedOwnerId);
  const name = prompt("Rename this owner.", owner.name)?.trim();
  if (!name) return;
  if (owners.some(o => o.id !== owner.id && o.name === name)) return alert("An owner with that name already exists.");
  owner.name = name;
  localStorage.setItem(OWNERS_STORAGE_KEY, JSON.stringify(owners));
  render();
});

document.querySelector("#addFxCompanyButton").addEventListener("click", addFxCompany);
document.querySelector("#fxYear").addEventListener("change", event => {
  fxYear = Number(event.target.value);
  renderFxLedger();
});

document.querySelector("#profitYear").addEventListener("change", event => {
  profitYear = Number(event.target.value);
  localStorage.setItem("term-deposit-profit-year-v1", String(profitYear));
  renderProfitChart();
});
els.profitChart.addEventListener("pointermove", inspectProfitChart);
els.profitChart.addEventListener("pointerdown", inspectProfitChart);

document.querySelector("#profitSeriesFilter").addEventListener("change", event => {
  const key = event.target.dataset.profitSeries;
  if (!PROFIT_SERIES.some(series => series.key === key)) return;
  if (event.target.checked) selectedProfitKeys.add(key); else selectedProfitKeys.delete(key);
  saveProfitSelection();
});
document.querySelector("#selectAllProfitSeries").addEventListener("click", () => {
  selectedProfitKeys = new Set(PROFIT_SERIES.map(series => series.key));
  saveProfitSelection();
});
document.querySelector("#clearProfitSeries").addEventListener("click", () => {
  selectedProfitKeys = new Set();
  saveProfitSelection();
});

document.querySelector("#profitDetailDate").addEventListener("change", event => {
  const validYearIndex = profitDateIndex(event.target.value, profitYear);
  const index = validYearIndex === null || !profitChartModel ? null : diffDays(profitChartModel.points[0].date, dateAtMidnight(event.target.value));
  if (index === null || index < 0 || index >= profitChartModel.points.length) {
    event.target.setCustomValidity("Choose a valid date within the selected period.");
    event.target.reportValidity();
    return;
  }
  showProfitPoint(index);
});
document.querySelector("#profitPreviousDay").addEventListener("click", () => {
  if (profitChartModel && profitDetailDate) showProfitPoint(diffDays(profitChartModel.points[0].date, profitDetailDate) - 1);
});
document.querySelector("#profitNextDay").addEventListener("click", () => {
  if (profitChartModel && profitDetailDate) showProfitPoint(diffDays(profitChartModel.points[0].date, profitDetailDate) + 1);
});
document.querySelector("#profitToday").addEventListener("click", () => {
  profitDetailDate = dateAtMidnight(new Date());
  profitYear = profitDetailDate.getFullYear();
  if (profitMonth) profitMonth = profitDetailDate.getMonth() + 1;
  localStorage.setItem("term-deposit-profit-year-v1", String(profitYear));
  renderProfitChart();
});

document.querySelector("#yieldCurrency").addEventListener("change", event => {
  yieldCurrency = event.target.value;
  localStorage.setItem(YIELD_CURRENCY_STORAGE_KEY, yieldCurrency);
  renderMonthlyOperatingYield();
});

document.querySelector("#addSavingsBankButton").addEventListener("click", addSavingsBank);
document.querySelector("#savingsYear").addEventListener("change", event => {
  savingsYear = Number(event.target.value);
  renderSavingsLedger();
});

document.querySelector("#fullExportButton").addEventListener("click", downloadFullBackup);
document.querySelector("#fullImportInput").addEventListener("change", importFullBackup);

document.querySelector("#fxPrincipalUsd").addEventListener("input", event => {
  if (selectedOwnerId === "all") return;
  const input = event.target, amount = parseFxAmount(input.value);
  const invalid = amount === null || amount < 0;
  input.setAttribute("aria-invalid", invalid ? "true" : "false");
  const status = document.querySelector("#fxPrincipalSaveStatus");
  status.classList.toggle("negative", invalid);
  if (invalid) { status.textContent = "Enter a non-negative position amount. Invalid values are not saved."; return; }
  fxOwnerData(selectedOwnerId, true).principalUsd = amount;
  saveFxLedger(); renderFxHedgeRatio();
  status.textContent = "Saved on this device.";
});

document.querySelector("#bankHistory").addEventListener("change", event => {
  if (!event.target.value) return;
  document.querySelector("#bankName").value = event.target.value;
  renderDepositHistory();
});
document.querySelector("#productHistory").addEventListener("change", event => {
  if (event.target.value) document.querySelector("#productName").value = event.target.value;
});
["bankName", "productName"].forEach(id => document.querySelector("#" + id).addEventListener("input", renderDepositHistory));

document.querySelectorAll("[data-overview-help]").forEach(button => {
  button.addEventListener("click", () => document.getElementById(button.dataset.overviewHelp).showModal());
});
document.querySelectorAll(".overview-help-dialog").forEach(dialog => {
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
});

document.querySelector("#profitMonth").addEventListener("change", event => {
  profitMonth = Number(event.target.value);
  profitDetailDate = null;
  renderProfitChart();
});

els.surplusAmount.addEventListener("blur", () => { if (els.surplusAmount.getAttribute("aria-invalid") !== "true") formatSurplusAmount(); });

["historyYear", "historyMonth"].forEach(id => document.querySelector("#" + id).addEventListener("change", event => {
  if (id === "historyYear") depositHistoryYear = Number(event.target.value);
  else depositHistoryMonth = Number(event.target.value);
  historySelectedDate = "";
  historySelectionBindings.clear();
  ["depositBalanceDate", "dailyInterestDate", "confirmedProfitDate"].forEach(key => document.querySelector("#" + key).value = "");
  ["depositBalanceChart", "interestChart", "confirmedProfitChart"].forEach(key => document.querySelector("#" + key).parentElement.scrollLeft = 0);
  renderChart(); renderConfirmedProfitChart();
}));

["startDate", "termMonths"].forEach(id => document.querySelector("#" + id).addEventListener("change", updateMaturityFromTerm));

document.querySelector("#confirmedProfitCurrency").addEventListener("change", () => renderConfirmedProfitChart());

MARGIN_SIMULATOR_FIELDS.forEach(key => {
  const input = document.querySelector("#margin-" + key);
  input.addEventListener("input", saveMarginSimulatorInput);
  input.addEventListener("blur", () => { if (input.value.trim() && input.getAttribute("aria-invalid") !== "true") input.value = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 }).format(parseFxAmount(input.value)); });
});
document.querySelector("#marginShockSlider").addEventListener("input", event => {
  document.querySelector("#margin-shockRate").value = event.target.value; saveMarginSimulatorInput();
});

["fxUnsettledProfit", "fxSettledProfit", "margin-equityYen"].forEach(id => withFxSignToggle(document.getElementById(id)));
