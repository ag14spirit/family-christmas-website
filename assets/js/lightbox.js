/**
 * Image Grid Lightbox
 * Click a photo in a grid to see it full-screen.
 * Uses a native <dialog> so the page behind is inert and focus is handled for us.
 */
(function () {
  "use strict";

  var lightbox = document.createElement("dialog");
  lightbox.className = "lightbox";
  lightbox.setAttribute("aria-label", "Enlarged photo");
  lightbox.innerHTML =
    '<button type="button" class="lightbox-close" aria-label="Close enlarged photo">&times;</button>' +
    '<img src="" alt="" />';
  document.body.appendChild(lightbox);

  var lightboxImg = lightbox.querySelector("img");
  var closeBtn = lightbox.querySelector(".lightbox-close");

  function open(img) {
    lightboxImg.src = img.currentSrc || img.src;
    lightboxImg.alt = img.alt;
    document.body.style.overflow = "hidden";
    lightbox.showModal();
  }

  function close() {
    lightbox.close();
  }

  lightbox.addEventListener("close", function () {
    document.body.style.overflow = "";
    lightboxImg.removeAttribute("src");
  });

  // Make each grid photo a keyboard-operable button. Done in JS so the
  // markdown content stays untouched. The photo's alt text is its name.
  document.querySelectorAll(".image.grid img").forEach(function (img) {
    img.setAttribute("role", "button");
    img.setAttribute("tabindex", "0");
    img.setAttribute("aria-haspopup", "dialog");
  });

  document.addEventListener("keydown", function (e) {
    var img = e.target.closest && e.target.closest(".image.grid img");
    if (img && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      open(img);
    }
  });

  // Esc: close only the lightbox. Without this, the Esc keyup that follows
  // would reach main.js and also close the article behind the lightbox.
  var swallowEscKeyup = false;
  lightbox.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      e.preventDefault();
      swallowEscKeyup = true;
      close();
    }
  });
  window.addEventListener(
    "keyup",
    function (e) {
      if (e.key === "Escape" && swallowEscKeyup) {
        swallowEscKeyup = false;
        e.stopImmediatePropagation();
      }
    },
    true
  );

  // Delegate clicks on any grid image. Listen in the capture phase, because
  // main.js stops clicks inside an article from bubbling up to the document.
  document.addEventListener(
    "click",
    function (e) {
      var img = e.target.closest(".image.grid img");
      if (img) {
        e.stopPropagation();
        open(img);
      }
    },
    true
  );

  // Clicks inside the dialog must not reach <body>, where main.js
  // would treat them as "click outside" and close the open article.
  lightbox.addEventListener("click", function (e) {
    e.stopPropagation();
    if (e.target === lightbox || e.target === closeBtn) close();
  });
})();
