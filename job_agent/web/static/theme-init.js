try {
  var t = localStorage.getItem("karreira_theme");
  var resolved =
    t === "light"
      ? "light"
      : t === "system"
        ? window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : "dark";
  document.documentElement.setAttribute("data-theme", resolved);
} catch (e) {
  document.documentElement.setAttribute("data-theme", "dark");
}
