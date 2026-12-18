/**
 * Copyright 2026 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

const fs = require('fs');
const path = require('path');

const srcDir = path.resolve(__dirname, '../demo');
const destDir = path.resolve(__dirname, '../.deploy_temp');

const GA_MEASUREMENT_ID = 'G-754F24EHD8';

const COOKIE_CONSENT_SNIPPET = `
    <div id="cookie-consent" role="region" aria-label="Cookie consent" hidden></div>
    <style>
      #cookie-consent {
        display: flex;
        align-items: center;
        justify-content: center;
        flex-wrap: wrap;
        gap: 1rem;
        position: fixed;
        bottom: 0;
        inset-inline: 0;
        padding: 1rem;
        background: var(--bg-color);
        color: var(--text-color);
        border-top: 1px solid var(--card-border);
        z-index: 100;
        transition:
          transform 0.3s ease-out,
          display 0.3s ease-out allow-discrete;
      }

      @starting-style {
        #cookie-consent {
          transform: translateY(100%);
        }
      }

      #cookie-consent[hidden] {
        display: none;
        transform: translateY(100%);
      }

      #cookie-consent a {
        color: var(--accent-color);
      }

      #cookie-consent button {
        white-space: nowrap;
        padding: 0.5rem 1rem;
        color: #fff;
        border: 0;
        background-color: #1a73e8;
        border-radius: 1rem;
        cursor: pointer;
      }
    </style>
    <script>
      (() => {
        const storageKey = "cdd-cookie-consent";
        const element = document.getElementById("cookie-consent");
        if (!element) return;

        try {
          if (localStorage.getItem(storageKey)) return;
        } catch {}

        const p = document.createElement("p");
        p.append(
          "Chrome.dev uses cookies from Google to deliver and enhance the quality of its services and to analyze traffic. ",
        );
        const link = document.createElement("a");
        link.href = "https://policies.google.com/technologies/cookies";
        link.textContent = "Learn more.";
        p.appendChild(link);

        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Ok, Got it.";
        button.addEventListener("click", () => {
          element.setAttribute("hidden", "");
          try {
            localStorage.setItem(storageKey, "1");
          } catch {}
        });

        const wrapper = document.createElement("p");
        wrapper.appendChild(button);
        element.replaceChildren(p, wrapper);
        element.removeAttribute("hidden");
      })();
    </script>`;

const GA_SNIPPET = `
    <script async src="https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag() {
        dataLayer.push(arguments);
      }
      gtag("js", new Date());
      gtag("config", "${GA_MEASUREMENT_ID}");
    </script>`;

const DEPLOY_INJECTION = `${COOKIE_CONSENT_SNIPPET}\n${GA_SNIPPET}\n`;

// 1. Clean destination
if (fs.existsSync(destDir)) {
  fs.rmSync(destDir, { recursive: true, force: true });
}
fs.mkdirSync(destDir, { recursive: true });

// 2. Helper to copy folder recursively
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// 3. Do copy
console.log('Copying demo to .deploy_temp...');
copyDir(srcDir, destDir);

// 4. Remove js folder
const jsDir = path.join(destDir, 'js');
if (fs.existsSync(jsDir)) {
  console.log('Removing .deploy_temp/js folder...');
  fs.rmSync(jsDir, { recursive: true, force: true });
}

// 5. Transform imports in js and html files, and inject GA + Cookie Consent in index.html
const ESM_BASE = 'https://esm.sh/view-transitions-toolkit';

function processFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      processFiles(fullPath);
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.html'))) {
      let content = fs.readFileSync(fullPath, 'utf8');

      if (entry.name === 'index.html') {
        const bodyCloseIndex = content.lastIndexOf('</body>');
        if (bodyCloseIndex === -1) {
          throw new Error(`Missing </body> tag in ${fullPath}`);
        }
        content =
          content.slice(0, bodyCloseIndex) +
          DEPLOY_INJECTION +
          content.slice(bodyCloseIndex);
      }

      // Replace patterns: "../js/animations.js" or "../../js/navigation.js" etc.
      // This matches both single and double quotes, and allows dots for relative path (../js/ or ../../js/ or js/)
      content = content.replace(/(['"])(?:\.{1,2}\/)+js\/([a-zA-Z0-9_-]+)\.js\1/g, (match, quote, filename) => {
        return `${quote}${ESM_BASE}/${filename}${quote}`;
      });

      fs.writeFileSync(fullPath, content, 'utf8');
      console.log(`Transformed: ${path.relative(destDir, fullPath)}`);
    }
  }
}

console.log('Transforming imports and injecting GA + Cookie Consent...');
processFiles(destDir);
console.log('Done preparing deploy directory!');
