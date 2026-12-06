// Runs before first paint: pick light or dark from the system so the window never
// flashes the wrong colour. main.js applies the saved preference once settings load.
document.documentElement.dataset.theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
