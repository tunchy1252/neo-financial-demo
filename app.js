const accountGrid = document.querySelector("#account-grid");
const statusBanner = document.querySelector("#connection-status");
const connectBank = document.querySelector("#connect-bank");
const disconnectAccount = document.querySelector("#disconnect-account");

async function redirectIfSignedOut() {
  const response = await fetch("/api/auth/me", { cache: "no-store" });
  if (response.status === 401) {
    window.location.replace("/signin");
    return null;
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The account service is unavailable.");
  return result.user;
}

function formatBalance(balance, currency) {
  if (!Number.isFinite(balance)) return "Balance unavailable";
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(balance);
  } catch {
    return `${balance.toFixed(2)} ${currency}`;
  }
}

function showAccounts(accounts) {
  accountGrid.replaceChildren();
  if (!accounts.length) {
    accountGrid.innerHTML = '<article class="empty-account"><span class="empty-icon">⌑</span><h3>No connected accounts</h3><p>Connect an eligible bank to securely view your account names and balances.</p></article>';
    return;
  }
  accounts.forEach((account) => {
    const card = document.createElement("article");
    card.className = "account-card";
    card.innerHTML = `<div class="account-card-top"><span>CONNECTED ACCOUNT</span><span class="live-dot">Active</span></div><h3></h3><p>Available balance</p><strong></strong>`;
    card.querySelector("h3").textContent = account.name;
    card.querySelector("strong").textContent = formatBalance(account.balance, account.currency);
    accountGrid.append(card);
  });
}

async function loadAccount() {
  try {
    const user = await redirectIfSignedOut();
    if (!user) return;
    document.querySelector("#user-name").textContent = user.username;
    document.querySelector("#user-avatar").textContent = user.username.slice(0, 1).toUpperCase();

    const response = await fetch("/api/accounts", { cache: "no-store" });
    const result = await response.json();
    connectBank.disabled = !result.configured;
    connectBank.onclick = () => {
      if (result.configured) window.location.assign("/auth/truelayer");
    };
    if (result.connected) {
      statusBanner.textContent = "Bank account connected with read-only access.";
      statusBanner.className = "status-banner connected";
      disconnectAccount.hidden = false;
      showAccounts(result.accounts);
      return;
    }
    if (result.configured) {
      statusBanner.textContent = "No bank account connected.";
      statusBanner.className = "status-banner";
    } else {
      statusBanner.textContent = "Bank connection is not configured on this server.";
      statusBanner.className = "status-banner";
      connectBank.disabled = true;
    }
  } catch (error) {
    statusBanner.textContent = error.message || "The account service is unavailable.";
  }
}

disconnectAccount.addEventListener("click", async () => {
  disconnectAccount.disabled = true;
  try {
    const response = await fetch("/api/disconnect", { method: "POST" });
    if (!response.ok) throw new Error("Could not disconnect the account.");
    disconnectAccount.hidden = true;
    statusBanner.textContent = "Bank account disconnected.";
    showAccounts([]);
  } catch (error) {
    statusBanner.textContent = error.message;
  } finally {
    disconnectAccount.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  await fetch("/api/auth/logout", { method: "POST" });
  window.location.replace("/signin");
});

loadAccount();
