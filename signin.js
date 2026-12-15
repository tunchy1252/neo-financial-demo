const form = document.querySelector("#signin-form");
const identity = document.querySelector("#identity");
const password = document.querySelector("#password");
const passwordToggle = document.querySelector("#password-toggle");
const formError = document.querySelector("#form-error");
const bankLink = document.querySelector("#bank-link");

passwordToggle.addEventListener("click", () => {
  const showing = password.type === "text";
  password.type = showing ? "password" : "text";
  passwordToggle.text = showing ? "Show" : "Hide";
  passwordToggle.textContent = passwordToggle.text;
  passwordToggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
  passwordToggle.setAttribute("aria-pressed", String(!showing));
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  formError.textContent = "";
  const submit = form.querySelector(".signin-button");
  submit.disabled = true;
  submit.firstChild.textContent = "Signing in ";
  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: identity.value, password: password.value })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Sign-in failed.");
    window.location.replace("/");
  } catch (error) {
    formError.textContent = error.message;
  } finally {
    submit.disabled = false;
    submit.firstChild.textContent = "Sign in ";
  }
});

fetch("/api/accounts")
  .then((response) => response.json())
  .then((result) => {
    bankLink.classList.toggle("disabled", !result.configured);
    bankLink.setAttribute("aria-disabled", String(!result.configured));
  })
  .catch(() => {
    bankLink.classList.add("disabled");
    bankLink.setAttribute("aria-disabled", "true");
  });

bankLink.addEventListener("click", (event) => {
  if (bankLink.getAttribute("aria-disabled") === "true") event.preventDefault();
});
