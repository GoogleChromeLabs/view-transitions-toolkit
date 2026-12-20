document.addEventListener("DOMContentLoaded", () => {
  // 1. Two-button tri-state Theme Switcher (no selection = system)
  const storageKey = "theme";
  const buttons = document.querySelectorAll(".theme-btn[data-theme-value]");

  const parseTheme = (value) =>
    value === "light" || value === "dark" ? value : null;

  const getStoredPreference = () => {
    try {
      return parseTheme(localStorage.getItem(storageKey));
    } catch {
      return null;
    }
  };

  const savePreference = (value) => {
    try {
      if (value) {
        localStorage.setItem(storageKey, value);
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage errors in restricted browsing contexts
    }
  };

  let currentTheme = getStoredPreference();

  const applyTheme = () => {
    if (currentTheme) {
      document.documentElement.setAttribute("data-theme", currentTheme);
    } else {
      document.documentElement.removeAttribute("data-theme");
    }

    buttons.forEach((btn) => {
      const isPressed = btn.getAttribute("data-theme-value") === currentTheme;
      btn.setAttribute("aria-pressed", String(isPressed));
    });
  };

  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const selectedTheme = parseTheme(btn.getAttribute("data-theme-value"));
      if (!selectedTheme) return;

      currentTheme = currentTheme === selectedTheme ? null : selectedTheme;
      savePreference(currentTheme);
      applyTheme();
    });
  });

  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    const nextTheme = event.key === null ? null : parseTheme(event.newValue);
    if (nextTheme === currentTheme) return;
    currentTheme = nextTheme;
    applyTheme();
  });

  applyTheme();

  // 2. Iframe Navigation Bar Controls
  const iframe = document.getElementById("demo-iframe");
  const navUrl = document.getElementById("nav-url");
  const btnBack = document.getElementById("nav-back");
  const btnForward = document.getElementById("nav-forward");
  const btnReload = document.getElementById("nav-reload");

  if (iframe && navUrl && btnBack && btnForward && btnReload) {
    let historyStack = ["/demo"];
    let currentIndex = 0;
    let isUserNav = true;

    btnBack.disabled = false;
    btnForward.disabled = true;

    btnBack.addEventListener("click", () => {
      if (currentIndex > 0) {
        isUserNav = false;
        currentIndex--;
        iframe.contentWindow.history.back();
      } else {
        window.location.href = "../";
      }
    });

    btnForward.addEventListener("click", () => {
      if (currentIndex < historyStack.length - 1) {
        isUserNav = false;
        currentIndex++;
        iframe.contentWindow.history.forward();
      }
    });

    btnReload.addEventListener("click", () => {
      iframe.contentWindow.location.reload();
    });

    iframe.addEventListener("load", () => {
      const path = iframe.contentWindow.location.pathname;
      let displayPath = "/demo";

      // Custom Display Path extraction (handles multi-page demos and falls back to /demo)
      if (path.includes("detail")) {
        const match = path.match(/detail\/(\d+)/);
        if (match) displayPath = `/detail/${match[1]}`;
      } else if (path.includes("about")) {
        displayPath = "/about";
      } else {
        const retargetMatch = path.match(/\/(0[1-4]-[a-z-]+)(?:\.html)?$/);
        if (retargetMatch) displayPath = `/${retargetMatch[1]}`;
      }

      if (isUserNav) {
        if (currentIndex < historyStack.length - 1) {
          historyStack = historyStack.slice(0, currentIndex + 1);
        }
        if (historyStack[currentIndex] !== displayPath) {
          historyStack.push(displayPath);
          currentIndex++;
        }
      } else {
        isUserNav = true;
      }

      navUrl.innerText = displayPath;

      btnBack.disabled = false;
      btnForward.disabled = currentIndex >= historyStack.length - 1;
    });
  }

  // 3. Maximize / Restore Demo Window in a Modal Dialog
  const btnMaximize = document.getElementById("nav-maximize");
  const shellFrame = document.querySelector(".shell-frame");
  const shellMain = shellFrame?.parentElement;

  if (btnMaximize && shellFrame && shellMain) {
    const moveNode = (parent, node, referenceNode = null) => {
      if ("moveBefore" in Element.prototype) {
        parent.moveBefore(node, referenceNode);
      } else {
        parent.insertBefore(node, referenceNode);
      }
    };

    const dialog = document.createElement("dialog");
    dialog.className = "shell-dialog";
    dialog.setAttribute("closedby", "any");
    dialog.setAttribute("aria-label", iframe?.title || "Maximized demo");
    document.body.append(dialog);

    let originalNextSibling = null;

    const syncMaximizeButton = (isMaximized) => {
      const label = isMaximized ? "Restore size" : "Maximize";
      btnMaximize.setAttribute("aria-pressed", String(isMaximized));
      btnMaximize.setAttribute("aria-label", label);
      btnMaximize.title = label;
    };

    const maximize = () => {
      if (dialog.open) return;
      originalNextSibling = shellFrame.nextSibling;
      moveNode(dialog, shellFrame, null);
      dialog.showModal();
      syncMaximizeButton(true);
      btnMaximize.focus({ preventScroll: true });
    };

    const restore = () => {
      if (shellFrame.parentElement !== shellMain) {
        moveNode(shellMain, shellFrame, originalNextSibling);
      }
      originalNextSibling = null;
      syncMaximizeButton(false);
    };

    btnMaximize.addEventListener("click", () => {
      if (dialog.open) {
        dialog.close();
        restore();
        btnMaximize.focus({ preventScroll: true });
      } else {
        maximize();
      }
    });

    dialog.addEventListener("close", () => {
      dialog.returnValue = "";
      if (shellFrame.parentElement !== shellMain) {
        restore();
        btnMaximize.focus({ preventScroll: true });
      }
    });

    // Light-dismiss fallback for browsers without closedby support
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const isOutside = (e) => {
        const rect = dialog.getBoundingClientRect();
        return (
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom
        );
      };
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = e.target === dialog && isOutside(e);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && e.target === dialog && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      });
    }
  }
});
