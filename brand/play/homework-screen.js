// Runs inside student-home-v3.html: turns its first phone into a Homework screen,
// reusing the design's own classes so the theme matches. Used by phones.cjs.
(() => {
  const phone = document.querySelector(".phone");
  const $ = (sel) => phone.querySelector(sel);

  const hero = $(".hero");
  hero.style.background = "var(--grape)";
  $(".greet").innerHTML = '<b style="font-size:30px">Homework</b>';
  $(".circle-btn.bell").remove();
  $(".say .bubble").textContent = "3 to do. Maths is due tomorrow.";

  $(".closeday").innerHTML = `
    <div class="top"><b>This week</b><span>5 of 8 done</span></div>
    <div style="display:flex; gap:5px; margin-top:12px">
      ${Array.from({ length: 8 }, (_, i) =>
        `<i style="flex:1; height:11px; border-radius:9px; background:${i < 5 ? "var(--green)" : "#E8E4DA"}"></i>`).join("")}
    </div>`;

  const row = (code, tone, title, small, end, done) => `
    <div class="trow${done ? " done" : ""}"><span class="sbj" style="background:var(--${tone}-t); color:var(--${tone}-d)">${code}</span>
    <div class="t"><span>${title}</span><small>${small}</small></div>${end}</div>`;
  const tick = '<span class="tick"><svg><use href="#check"/></svg></span>';
  const go = (label) => `<span class="go">${label}<svg width="14" height="14"><use href="#chev"/></svg></span>`;

  $(".body").innerHTML = `
    <div class="card">
      <div class="sec"><h3><span class="ico" style="background:var(--sun)"><svg style="color:var(--ink)"><use href="#pen"/></svg></span>To do</h3><span>3 left</span></div>
      <div class="tl-list">
        ${row("Ma", "grape", "Exercise 4.2, Q1–10", '<span class="due">Due tomorrow</span> · Maths', tick)}
        ${row("Hi", "coral", "Quiz: lesson 6 words", "Hindi · 8 questions", go("Start"))}
        ${row("Sc", "green", "Draw a plant cell", "Science · due Monday", tick)}
      </div>
    </div>
    <div class="card">
      <div class="sec"><h3><span class="ico" style="background:var(--green)"><svg style="color:#fff"><use href="#check"/></svg></span>Done</h3><span>this week</span></div>
      <div class="tl-list">
        ${row("En", "blue", '10 lines on "My hero"', "English", tick, true)}
        ${row("SS", "coral", "Map of India", "Social science", tick, true)}
      </div>
    </div>`;

  // light up Homework in the tab bar instead of Home
  const label = (text) => [...phone.querySelectorAll("*")].reverse()
    .find((e) => e.children.length === 0 && e.textContent.trim() === text);
  const homework = label("Homework") && [...phone.querySelectorAll("*")].filter((e) => e.textContent.trim() === "Homework").pop();
  const items = [...phone.querySelectorAll("*")].filter((e) => ["Home", "Homework"].includes(e.textContent.trim()) && e.querySelector("svg"));
  const home = items.find((e) => e.textContent.trim() === "Home");
  const hw = items.find((e) => e.textContent.trim() === "Homework");
  if (home && hw && homework) {
    const [a, b] = [home.className, hw.className];
    const [s, t] = [home.getAttribute("style"), hw.getAttribute("style")];
    home.setAttribute("class", b);
    hw.setAttribute("class", a);
    home.setAttribute("style", t || "");
    hw.setAttribute("style", s || "");
  }
  return Boolean(home && hw);
})();
