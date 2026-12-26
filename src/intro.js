// The opening screen: the name rises letter by letter while a counter runs to
// 100%, then a curved curtain lifts off the page. Its styles are in index.html
// so the pink cover is there from the very first moment.
const SHORTEST = 1500; // ms, long enough to read the name
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Returns a function to call once the page behind the curtain is ready.
export function playIntro() {
  const intro = document.getElementById('intro');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return () => { document.documentElement.classList.add('opened'); intro.remove(); };
  }

  const count = intro.querySelector('.count');
  let ready = false, leaving = false, began = 0;
  const leave = () => {
    if (leaving) return;
    leaving = true;
    clearInterval(timer);
    intro.classList.add('out');
    document.documentElement.classList.add('opened'); // the sign-up page's name rises too
    setTimeout(() => intro.remove(), 1500);
  };
  const timer = setInterval(() => {
    if (!began) return;
    const part = Math.min(1, (performance.now() - began) / SHORTEST);
    // Waits just short of 100% for anything that is still loading.
    const shown = Math.min(ready ? 100 : 96, Math.round(100 * (1 - (1 - part) ** 2)));
    count.textContent = `${shown}%`;
    if (shown === 100) { clearInterval(timer); setTimeout(leave, 250); }
  }, 30);
  // Start in the right typeface, but do not hold everything up for it.
  Promise.race([document.fonts.load('700 1em "Afacad Flux Variable"'), wait(800)]).catch(() => {}).then(() => {
    began = performance.now();
    intro.classList.add('in');
  });
  // In a hurry? A click or key press lifts the curtain as soon as the page is ready.
  let hurry = false;
  const skip = () => { hurry = true; if (ready) leave(); };
  intro.addEventListener('click', skip);
  addEventListener('keydown', skip, { once: true });
  return () => { ready = true; if (hurry) leave(); };
}
