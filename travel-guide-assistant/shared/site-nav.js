(function () {
  "use strict";

  var items = [
    { id: "home", label: "首页", href: "home.html" },
    { id: "destination", label: "目的地", href: "explore.html" },
    { id: "guides", label: "攻略", href: "guides.html" },
    { id: "community", label: "社区", href: "community.html" }
  ];
  var mobileItems = items.concat([
    { id: "assistant", label: "AI 助手", href: "assistant.html" },
    { id: "planner", label: "行程规划", href: "planner.html" }
  ]);

  var page = (window.location.pathname.split("/").pop() || "home.html").toLowerCase();
  var activeId = page === "home.html" ? "home"
    : ["explore.html", "destination.html", "compare.html"].indexOf(page) >= 0 ? "destination"
      : ["guides.html", "guide-detail.html"].indexOf(page) >= 0 ? "guides"
        : page === "community.html" ? "community"
          : page === "assistant.html" ? "assistant" : page === "planner.html" ? "planner" : "";

  function linkMarkup(className, entries) {
    return entries.map(function (item) {
      var active = item.id === activeId ? " active" : "";
      return '<a class="' + className + active + '" href="' + item.href + '"' + (active ? ' aria-current="page"' : '') + '>' + item.label + '</a>';
    }).join("");
  }

  function isExpectedNav(nav, className) {
    var links = Array.prototype.slice.call(nav.querySelectorAll("a"));
    return links.length === items.length && links.every(function (link, index) {
      var item = items[index];
      return link.getAttribute("href") === item.href
        && link.textContent.trim() === item.label
        && link.classList.contains(className)
        && (item.id === activeId ? link.classList.contains("active") : !link.classList.contains("active"));
    });
  }

  function normalizeNav(nav, className) {
    nav.classList.add("tm-shared-nav");
    if (isExpectedNav(nav, className)) return;
    nav.innerHTML = linkMarkup(className, items);
  }

  function setMenuOpen(topbar, open) {
    topbar.classList.toggle("tm-nav-open", open);
    topbar.querySelector(".tm-shared-mobile-nav").hidden = !open;
    topbar.querySelector(".tm-nav-toggle").setAttribute("aria-expanded", String(open));
  }

  function ensureMobileNav(topbar) {
    var right = topbar.querySelector(".topbar-right");
    if (!right || right.querySelector(".tm-nav-toggle")) return;

    var menuButton = document.createElement("button");
    menuButton.type = "button";
    menuButton.className = "icon-btn tm-nav-toggle";
    menuButton.title = "打开菜单";
    menuButton.setAttribute("aria-label", "打开菜单");
    menuButton.setAttribute("aria-expanded", "false");
    menuButton.setAttribute("aria-controls", "tm-mobile-menu");
    menuButton.innerHTML = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/><path d="m5 5 14 14M19 5 5 19"/></svg>';
    right.appendChild(menuButton);

    var mobileNav = document.createElement("nav");
    mobileNav.id = "tm-mobile-menu";
    mobileNav.setAttribute("aria-label", "主导航");
    mobileNav.className = "mobile-nav tm-shared-mobile-nav";
    mobileNav.hidden = true;
    mobileNav.innerHTML = linkMarkup("mobile-nav-link", mobileItems);
    topbar.appendChild(mobileNav);
    mobileNav.addEventListener("click", function (event) {
      // The current planner URL may hold a draft or saved trip ID.
      if (event.target.getAttribute("href") === page) {
        event.preventDefault();
        setMenuOpen(topbar, false);
        menuButton.focus();
      }
    });

    menuButton.addEventListener("click", function () {
      setMenuOpen(topbar, mobileNav.hidden);
    });
  }

  function ensureAvatar(topbar) {
    var avatar = topbar.querySelector(".avatar");
    if (!avatar) {
      if (topbar.querySelector(".tm-profile-link, .tm-profile-text")) return;
      var right = topbar.querySelector(".topbar-right");
      if (!right) return;
      var profileText = document.createElement("a");
      profileText.className = "tm-profile-text";
      profileText.href = "profile.html";
      profileText.setAttribute("aria-label", "个人中心");
      profileText.innerHTML = '<span>个人中心</span><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1"/></svg>';
      right.appendChild(profileText);
      return;
    }
    if (avatar.parentElement && avatar.parentElement.matches("a")) return;
    var profileLink = document.createElement("a");
    profileLink.className = "tm-profile-link";
    profileLink.href = "profile.html";
    profileLink.setAttribute("aria-label", "个人中心");
    avatar.parentNode.insertBefore(profileLink, avatar);
    profileLink.appendChild(avatar);
  }

  function enhanceTopbar(topbar) {
    var left = topbar.querySelector(".topbar-left");
    var desktopNav = topbar.querySelector(".nav-links");
    if (!desktopNav && left) {
      desktopNav = document.createElement("nav");
      desktopNav.className = "nav-links";
      left.appendChild(desktopNav);
    }
    if (desktopNav) normalizeNav(desktopNav, "nav-link");
    ensureAvatar(topbar);
    ensureMobileNav(topbar);
  }

  function enhanceAll() {
    Array.prototype.forEach.call(document.querySelectorAll(".topbar"), enhanceTopbar);
  }

  function start() {
    enhanceAll();
    new MutationObserver(enhanceAll).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      var topbar = document.querySelector(".topbar.tm-nav-open");
      if (topbar) {
        setMenuOpen(topbar, false);
        topbar.querySelector(".tm-nav-toggle").focus();
      }
    });
    document.addEventListener("click", function (event) {
      var topbar = document.querySelector(".topbar.tm-nav-open");
      if (topbar && !topbar.contains(event.target)) setMenuOpen(topbar, false);
    });
    window.matchMedia("(max-width: 768px)").addEventListener("change", function () {
      var topbar = document.querySelector(".topbar.tm-nav-open");
      if (topbar) setMenuOpen(topbar, false);
    });
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
