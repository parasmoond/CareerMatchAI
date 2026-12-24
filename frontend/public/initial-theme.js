// Run before first paint without permitting inline scripts.
try {
  const saved = localStorage.getItem("careermatchai.theme")
  document.documentElement.dataset.theme = ["dark", "light", "winter"].includes(saved) ? saved : "dark"
} catch {
  document.documentElement.dataset.theme = "dark"
}
