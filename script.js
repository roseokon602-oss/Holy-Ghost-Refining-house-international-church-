const menuButton = document.querySelector(".menu-toggle");
const navigation = document.querySelector(".primary-nav");

if (menuButton && navigation) {
  menuButton.addEventListener("click", () => {
    const expanded = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!expanded));
    menuButton.setAttribute("aria-label", expanded ? "Open navigation" : "Close navigation");
    const label = menuButton.querySelector(".visually-hidden");
    if (label) label.textContent = expanded ? "Open navigation" : "Close navigation";
    navigation.classList.toggle("is-open", !expanded);
  });

  navigation.addEventListener("click", (event) => {
    if (event.target instanceof HTMLAnchorElement) {
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "Open navigation");
      const label = menuButton.querySelector(".visually-hidden");
      if (label) label.textContent = "Open navigation";
      navigation.classList.remove("is-open");
    }
  });
}

const year = document.querySelector("[data-year]");
if (year) year.textContent = String(new Date().getFullYear());

const countdown = document.querySelector("[data-countdown]");
if (countdown) {
  const targetTime = Date.parse(countdown.getAttribute("data-countdown") || "");
  const countdownValue = countdown.querySelector("strong");
  if (Number.isFinite(targetTime) && countdownValue) {
    const updateCountdown = () => {
      const remaining = targetTime - Date.now();
      if (remaining <= 0) {
        countdownValue.textContent = "Sample date passed";
        return;
      }
      const days = Math.floor(remaining / 86_400_000);
      const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
      countdownValue.textContent = `${days} days · ${hours} hours`;
    };
    updateCountdown();
    window.setInterval(updateCountdown, 60_000);
  }
}

const galleryDialog = document.querySelector(".gallery-dialog");
const dialogArt = galleryDialog?.querySelector(".dialog-art");
const dialogCaption = galleryDialog?.querySelector(".dialog-caption");

if (galleryDialog instanceof HTMLDialogElement && dialogArt && dialogCaption) {
  document.querySelectorAll(".gallery-tile").forEach((tile) => {
    tile.addEventListener("click", () => {
      const artClass = [...tile.classList].find((className) => className.startsWith("art-"));
      if (!artClass) return;
      dialogArt.className = `dialog-art ${artClass}`;
      dialogCaption.textContent = tile.querySelector("span")?.textContent || "Illustrative artwork";
      galleryDialog.showModal();
    });
  });

  galleryDialog.querySelector(".dialog-close")?.addEventListener("click", () => galleryDialog.close());
  galleryDialog.addEventListener("click", (event) => {
    if (event.target === galleryDialog) galleryDialog.close();
  });
}

const revealItems = document.querySelectorAll(".reveal");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

if ("IntersectionObserver" in window && !reducedMotion) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    }
  }, { threshold: 0.12 });
  revealItems.forEach((item) => revealObserver.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("is-visible"));
}

const canvas = document.querySelector(".particle-field");
const context = canvas?.getContext("2d");
const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

if (canvas && context && !motionPreference.matches) {
  const particles = [];
  let animationFrame = 0;
  let width = 0;
  let height = 0;
  const particleCount = Math.min(42, Math.floor(window.innerWidth / 30));

  const resizeCanvas = () => {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.floor(width * pixelRatio);
    canvas.height = Math.floor(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    particles.length = 0;
    for (let index = 0; index < particleCount; index += 1) {
      particles.push({
        x: Math.random() * width,
        y: Math.random() * height,
        radius: Math.random() * 1.4 + 0.35,
        alpha: Math.random() * 0.45 + 0.15,
        drift: Math.random() * 0.22 + 0.05,
        phase: Math.random() * Math.PI * 2,
      });
    }

    const publicList = document.querySelectorAll("[data-public-items]");
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);

    function renderPublishedItems(items) {
      for (const container of publicList) {
        const type = container.dataset.publicItems;
        const matchingItems = items.filter((item) => item.type === type);
        if (type === "ministry") {
          container.innerHTML = matchingItems.map((item) => `
            <article class="ministry-card reveal is-visible">
              <div class="editorial-art art-word" aria-hidden="true"><span class="art-label">MINISTRY</span></div>
              <div class="card-meta"><span>${escapeHtml(item.category || "Ministry")}</span><span>Published</span></div>
              <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>
            </article>`).join("");
        } else if (type === "event") {
          container.innerHTML = matchingItems.map((item) => `
            <article class="cms-event-card">
              <div class="card-meta"><span>${escapeHtml(item.category || "Church event")}</span><span>Upcoming programme</span></div>
              <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>
              <div class="cms-event-facts">
                ${item.date ? `<span><b>Date:</b> ${escapeHtml(item.date)}</span>` : ""}
                ${item.time ? `<span><b>Time:</b> ${escapeHtml(item.time)}</span>` : ""}
                ${item.venue ? `<span><b>Venue:</b> ${escapeHtml(item.venue)}</span>` : ""}
                ${item.theme ? `<span><b>Theme:</b> ${escapeHtml(item.theme)}</span>` : ""}
              </div>
            </article>`).join("");
        } else if (type === "flyer") {
          container.innerHTML = matchingItems.map((item) => `
            <article class="cms-flyer-card">
              ${item.file?.previewUrl ? `<img src="${escapeHtml(item.file.previewUrl)}" alt="Flyer preview for ${escapeHtml(item.title)}">` : ""}
              <div class="card-meta"><span>${escapeHtml(item.category || "Programme")}</span><span>${item.file?.mime === "application/pdf" ? "PDF" : "Image"}</span></div>
              <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>
              ${item.file ? `<a class="text-link" href="${escapeHtml(item.file.downloadUrl)}">Download original flyer <span aria-hidden="true">↓</span></a>` : ""}
            </article>`).join("");
        } else if (type === "sermon") {
          container.innerHTML = matchingItems.map((item) => `
            <article class="cms-content-card"><div class="card-meta"><span>${escapeHtml(item.category || "Sermon")}</span><span>${escapeHtml(item.author || "Message")}</span></div>
              <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description || item.body)}</p>
              ${item.file ? `<a class="text-link" href="${escapeHtml(item.file.downloadUrl)}">Download message resource <span aria-hidden="true">↓</span></a>` : ""}
            </article>`).join("");
        } else if (type === "testimony") {
          container.innerHTML = matchingItems.map((item) => `
            <article class="cms-content-card"><span class="sample-chip">${escapeHtml(item.category || "Testimony")}</span>
              <blockquote>${escapeHtml(item.body || item.description)}</blockquote>
              <div class="testimony-author"><span class="avatar">${escapeHtml(item.title.slice(0, 1).toUpperCase())}</span><span><strong>${escapeHtml(item.title)}</strong><small>Shared testimony</small></span></div>
            </article>`).join("");
        } else if (type === "gallery") {
          container.innerHTML = matchingItems.map((item) => `
            <a class="cms-gallery-card" href="${escapeHtml(item.file.previewUrl)}" target="_blank" rel="noopener noreferrer">
              <img src="${escapeHtml(item.file.previewUrl)}" alt="${escapeHtml(item.title)}">
              <span>${escapeHtml(item.title)}</span>
            </a>`).join("");
        } else if (type === "blog") {
          container.innerHTML = matchingItems.map((item) => `
            <article class="journal-card"><div class="journal-art journal-art-one"><span>${escapeHtml(item.category || "JOURNAL")}</span></div>
              <div class="journal-body"><span class="card-meta">${escapeHtml(item.author || "Church journal")}${item.date ? ` · ${escapeHtml(item.date)}` : ""}</span>
                <h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.description)}</p>
                <details class="journal-full"><summary>Read article</summary><p>${escapeHtml(item.body)}</p></details>
              </div>
            </article>`).join("");
        }
      }
    }

    if (publicList.length) {
      fetch("/api/public")
        .then((response) => {
          if (!response.ok) throw new Error("Published website content could not be loaded.");
          return response.json();
        })
        .then((data) => renderPublishedItems(data.items))
        .catch((error) => {
          const message = document.createElement("p");
          message.className = "cms-status";
          message.setAttribute("role", "status");
          message.textContent = `${error.message} Please refresh the page or contact the site administrator.`;
          document.querySelector("#events")?.append(message);
        });
    }

    const testimonyForm = document.querySelector("#testimony-form");
    if (testimonyForm) {
      testimonyForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const status = testimonyForm.querySelector(".form-status");
        const submit = testimonyForm.querySelector('button[type="submit"]');
        status.textContent = "";
        submit.disabled = true;
        try {
          const formValues = Object.fromEntries(new FormData(testimonyForm));
          const response = await fetch("/api/testimonies", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(formValues),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Your testimony could not be submitted.");
          status.textContent = result.message;
          testimonyForm.reset();
        } catch (error) {
          status.textContent = error.message;
        } finally {
          submit.disabled = false;
        }
      });
    }
  };

  const drawParticles = (time) => {
    context.clearRect(0, 0, width, height);
    for (const particle of particles) {
      const shimmer = 0.72 + Math.sin(time / 1200 + particle.phase) * 0.28;
      particle.y -= particle.drift;
      if (particle.y < -4) {
        particle.y = height + 4;
        particle.x = Math.random() * width;
      }
      context.beginPath();
      context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
      context.fillStyle = `rgba(233, 198, 126, ${particle.alpha * shimmer})`;
      context.fill();
    }
    animationFrame = window.requestAnimationFrame(drawParticles);
  };

  resizeCanvas();
  animationFrame = window.requestAnimationFrame(drawParticles);
  window.addEventListener("resize", resizeCanvas, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      window.cancelAnimationFrame(animationFrame);
    } else {
      animationFrame = window.requestAnimationFrame(drawParticles);
    }
  });

  motionPreference.addEventListener("change", (event) => {
    if (event.matches) {
      window.cancelAnimationFrame(animationFrame);
      context.clearRect(0, 0, width, height);
    }
  });
}
