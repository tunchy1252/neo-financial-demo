const formatCurrency = (amount) => new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2
}).format(Number.isFinite(amount) ? amount : 0);

const escrowPrice = document.querySelector("#escrow-price");
const escrowPercent = document.querySelector("#escrow-percent");
const escrowPercentValue = document.querySelector("#escrow-percent-value");
const escrowResult = document.querySelector("#escrow-result");

function updateEscrowEstimate() {
  const price = Math.max(0, Number(escrowPrice.value) || 0);
  const percent = Number(escrowPercent.value);
  escrowPercentValue.textContent = `${percent}%`;
  escrowResult.textContent = formatCurrency(price * percent / 100);
}

escrowPrice.addEventListener("input", updateEscrowEstimate);
escrowPercent.addEventListener("input", updateEscrowEstimate);

const principalInput = document.querySelector("#principal");
const apyInput = document.querySelector("#apy");
const yearsInput = document.querySelector("#years");

function updateCompoundEstimate() {
  const principal = Math.max(0, Number(principalInput.value) || 0);
  const annualRate = Number(apyInput.value) / 100;
  const years = Number(yearsInput.value);
  const endingBalance = principal * (1 + annualRate) ** years;
  const growth = endingBalance - principal;

  document.querySelector("#apy-value").textContent = Number(apyInput.value).toFixed(2);
  document.querySelector("#years-value").textContent = years;
  document.querySelector("#compound-total").textContent = formatCurrency(endingBalance);
  document.querySelector("#compound-growth").textContent = `+${formatCurrency(growth)}`;
  document.querySelector("#chart-end-year").textContent = `Year ${years}`;
  document.querySelector("#dash-projection-total").textContent = formatCurrency(endingBalance);

  const chart = document.querySelector("#compound-chart");
  chart.replaceChildren();
  for (let year = 0; year <= years; year += 1) {
    const bar = document.createElement("span");
    const value = principal * (1 + annualRate) ** year;
    const height = principal === 0 ? 8 : Math.max(8, value / endingBalance * 100);
    bar.style.height = `${height}%`;
    bar.setAttribute("aria-label", `Year ${year}: ${formatCurrency(value)}`);
    chart.append(bar);
  }

  const dashboardChart = document.querySelector("#dashboard-projection-chart");
  dashboardChart.replaceChildren();
  for (let year = 0; year <= 5; year += 1) {
    const bar = document.createElement("span");
    const value = principal * (1 + annualRate) ** year;
    bar.style.height = `${principal === 0 ? 8 : Math.max(8, value / (principal * (1 + annualRate) ** 5) * 100)}%`;
    dashboardChart.append(bar);
  }
}

[principalInput, apyInput, yearsInput].forEach((input) => {
  input.addEventListener("input", updateCompoundEstimate);
});

const searchForm = document.querySelector("#site-search-form");
const searchInput = document.querySelector("#site-search-input");
const searchResults = document.querySelector("#search-results");
const searchableSections = [
  { id: "escrow", title: "Escrow education", keywords: "escrow stages deposit transaction release buyer seller sample status calculator protection" },
  { id: "money-market", title: "Money-market accounts and calculator", keywords: "money market savings apy interest compound liquidity rates fees deposit account mutual fund" },
  { id: "investing", title: "Investment options", keywords: "investing stocks etfs bonds treasury mutual funds portfolio diversified risk time horizon" },
  { id: "dashboard", title: "Account dashboard", keywords: "dashboard account balances transaction history savings escrow display" },
  { id: "learn", title: "Financial learning and FAQs", keywords: "learn guide faq education financial security identity privacy" },
  { id: "about", title: "About NEO Financial", keywords: "about mission contact values fictional demo" }
];

function runSearch(event) {
  event.preventDefault();
  const query = searchInput.value.trim().toLowerCase();
  searchResults.replaceChildren();
  if (!query) {
    searchInput.focus();
    return;
  }
  const terms = query.split(/\s+/).filter(Boolean);
  const matches = searchableSections.filter((section) => {
    const searchableText = `${section.title} ${section.keywords}`.toLowerCase();
    return terms.every((term) => searchableText.includes(term));
  });
  if (matches.length === 0) {
    const empty = document.createElement("p");
    empty.className = "search-empty";
    empty.textContent = "No exact matches. Try “escrow”, “savings”, “risk”, or “FAQ”.";
    searchResults.append(empty);
    return;
  }
  const list = document.createElement("div");
  list.className = "search-result-list";
  matches.forEach((section) => {
    const link = document.createElement("a");
    link.className = "search-result-link";
    link.href = `#${section.id}`;
    link.textContent = `${section.title} ↗`;
    link.addEventListener("click", () => searchResults.replaceChildren());
    list.append(link);
  });
  searchResults.append(list);
}

searchForm.addEventListener("submit", runSearch);
document.querySelector(".search-trigger").addEventListener("click", () => {
  document.querySelector("#search").scrollIntoView({ behavior: "smooth" });
  searchInput.focus({ preventScroll: true });
});

const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector("#primary-nav");
menuToggle.addEventListener("click", () => {
  const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Open navigation" : "Close navigation");
  primaryNav.classList.toggle("open", !isOpen);
});
primaryNav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    menuToggle.setAttribute("aria-expanded", "false");
    menuToggle.setAttribute("aria-label", "Open navigation");
    primaryNav.classList.remove("open");
  });
});

const dialog = document.querySelector("#demo-dialog");
document.querySelectorAll("[data-open-demo]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector("#dialog-status").textContent = "";
    dialog.showModal();
  });
});
document.querySelector(".dialog-close").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", (event) => {
  if (event.target === dialog) dialog.close();
});
document.querySelector("#verify-demo").addEventListener("click", () => {
  document.querySelector("#dialog-status").textContent = "Account overview opened — no live bank connection was made.";
  dialog.close();
  document.querySelector("#dashboard").scrollIntoView({ behavior: "smooth", block: "start" });
});

const transactionFilter = document.querySelector("#transaction-filter");
transactionFilter.addEventListener("click", () => {
  const isShowingCredits = transactionFilter.dataset.filter !== "credit";
  transactionFilter.dataset.filter = isShowingCredits ? "credit" : "all";
  transactionFilter.innerHTML = isShowingCredits ? "Credits only <span>⌄</span>" : "All activity <span>⌄</span>";
  transactionFilter.setAttribute("aria-pressed", String(isShowingCredits));
  document.querySelectorAll(".activity-row").forEach((row) => {
    row.classList.toggle("filtered-out", isShowingCredits && row.dataset.activity !== "credit");
  });
});

updateEscrowEstimate();
updateCompoundEstimate();
