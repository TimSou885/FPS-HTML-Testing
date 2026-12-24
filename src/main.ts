const app = document.querySelector<HTMLElement>('#app');
if (!app) throw new Error('Missing #app');

document.documentElement.dataset.version =
  import.meta.env.VITE_COMMIT_SHA ?? 'development';

// M1 在此組裝 core、engine、platform 與 ui。
app.textContent = 'Game ready';
app.dataset.ready = 'true';
