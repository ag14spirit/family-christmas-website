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

  // Delegate clicks on any grid image.
  document.addEventListener("click", function (e) {
    var img = e.target.closest(".image.grid img");
    if (img) {
      e.stopPropagation();
      open(img);
    }
  });

  // Clicks inside the dialog must not reach <body>, where main.js
  // would treat them as "click outside" and close the open article.
  lightbox.addEventListener("click", function (e) {
    e.stopPropagation();
    if (e.target === lightbox || e.target === closeBtn) close();
  });
})();
