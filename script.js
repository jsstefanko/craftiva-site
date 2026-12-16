const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");

function setMenu(open) {
  if (!menuToggle || !primaryNav) return;

  menuToggle.setAttribute("aria-expanded", String(open));
  primaryNav.classList.toggle("is-open", open);
  document.body.classList.toggle("menu-open", open);
}

menuToggle?.addEventListener("click", () => {
  setMenu(menuToggle.getAttribute("aria-expanded") !== "true");
});

primaryNav?.addEventListener("click", (event) => {
  if (event.target.closest("a")) setMenu(false);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") setMenu(false);
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 900) setMenu(false);
});

const revealItems = document.querySelectorAll(".reveal");

if ("IntersectionObserver" in window) {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, { rootMargin: "0px 0px -8%", threshold: 0.08 });

  revealItems.forEach((item) => observer.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("is-visible"));
}

// Hide expired offers, including on pages left open past the end date.
function updatePromotions() {
  document.querySelectorAll("[data-sale-price-ends]").forEach((price) => {
    const active = Date.now() < Date.parse(price.dataset.salePriceEnds);
    price.classList.toggle("is-on-sale", active);
    price.querySelector(".price-sale").hidden = !active;
  });
  document.querySelectorAll("[data-promotion-ends]").forEach((offer) => {
    offer.hidden = Date.now() >= Date.parse(offer.dataset.promotionEnds);
  });
}
updatePromotions();
setInterval(updatePromotions, 60000);
