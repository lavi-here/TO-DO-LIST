# Daily To-Do Tracker

A modern, responsive daily habit and to-do tracker with automatic midnight refresh, streak tracking, and cross-device sync via GitHub Gist.

## Live Demo
https://lavi-here.github.io/TO-DO-LIST/

## Features
- **Automatic Daily Refresh**: Add your daily tasks once and they stay on your list, automatically resetting at midnight in your local timezone.
- **Daily & One-Time Tasks**: Switch any task between `Daily` (recurring) and `One-time` (stays until completed & cleared).
- **Progress Ring & Streaks**: Track today's completion percentage, active day streaks (`🔥`), and a 7-day consistency strip.
- **Mobile & Laptop Sync (GitHub Gist)**: Connect a GitHub Personal Access Token (with `gist` scope) once on each device to keep tasks and streaks synced automatically across phone and laptop in a private Gist.
- **Light & Dark Theme**: Clean, responsive UI with a quick Light/Dark mode toggle and inline task editing.

## Setup Cross-Device Sync
1. Click **Local Only** in the top bar of the app.
2. Generate a GitHub Personal Access Token with the **gist** scope.
3. Paste the token on your laptop and click **Connect & Sync**.
4. Open the same site on your mobile browser and paste the same token — your tasks sync automatically.

## Technologies Used
- HTML5
- CSS3 (CSS Variables, Glassmorphism, Responsive Layout)
- Vanilla JavaScript (LocalStorage, GitHub Gist REST API)

## Author
Made with ❤️ by Lavi
