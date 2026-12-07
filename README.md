<div align="center">

# SAVE THE GIRL

**260m Midnight Alley VIP Escort Shooter built with Three.js & TypeScript**

[![Play on itch.io](https://img.shields.io/badge/Play%20on-itch.io-FA5C5C?style=for-the-badge&logo=itch.io&logoColor=white)](https://iamdistracto.itch.io/save-the-girl)
[![Three.js](https://img.shields.io/badge/Three.js-000000?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)
[![HTML5 WebGL](https://img.shields.io/badge/HTML5-WebGL-E34F26?style=for-the-badge&logo=webgl&logoColor=white)](https://www.khronos.org/webgl/)

### [**Play on itch.io**](https://iamdistracto.itch.io/save-the-girl) &nbsp;·&nbsp; [**Play on GitHub Pages**](https://iamdistracto.github.io/save-the-girl/)

*Step into the boots of a close-protection specialist in a rain-soaked cyberpunk alley. Escort a high-value VIP 260 meters to an armored extraction SUV while neutralizing rooftop snipers, commanding tactical cover holds, and physically body-blocking lethal laser locks with your Kevlar vest.*

</div>

---

## Gameplay Features

- **260m Midnight Alley Escort Across 3 Escalating Zones:**
  - **Zone 1 (`260m – 180m` · Backstage Service Lane):** Wide sightlines, steel dumpsters for cover, and introductory rooftop snipers.
  - **Zone 2 (`180m – 80m` · Neon Mid-Alley):** Flanking doorway ambushers, parked courier vehicles, and panicked civilians in the line of fire (`-600 PTS` penalty for collateral hits).
  - **Zone 3 (`80m – 0m` · Barricade Choke Point):** Multi-angle sniper crossfires, concrete jersey barriers, and a final three-threat ambush defending the armored extraction SUV.
- **Sniper Laser Lock-On Warnings:** Track crimson laser sights slicing through the rain and eliminate rooftop snipers, doorway ambushers, and car flankers before their **2.2-second lock** fires.
- **VIP `HOLD` / `MOVE` Tactical Commands:** Order the VIP to advance down the alley or sprint and crouch behind nearby cover obstacles while you clear crossfires.
- **Focus Slow-Mo Mode:** Trigger heightened tactical focus to slow world time by **50%**, line up precision shots, and survive overlapping ambushes.
- **Kevlar Body-Blocking:** When a sniper lock is about to fire and you cannot clear the angle in time, step directly into the laser beam to intercept the round with your 3-plate Kevlar vest.
- **Tactical Ranking & Cinematic Extraction:** Earn **`S`**, **`A`**, **`B`**, or **`C`** mission grades based on completion speed, accuracy, body-blocks, and civilian safety, culminating in a rank-reactive extraction moment beside the open armored SUV.

---

## Controls

**Save The Girl** supports both desktop pointer-lock mouse aiming and a responsive multi-touch mobile HUD with magnetic aim-assist friction.

| Action | Mobile (Touch HUD) | Desktop (Keyboard & Mouse) |
| :--- | :--- | :--- |
| **Move Bodyguard** | **Left Virtual Thumbstick** (360° drag) | **`W` `A` `S` `D`** or **Arrow Keys** |
| **Aim Sidearm** | **Right-Side Screen Drag** (direct 1:1 look + aim assist) | **Mouse Look** (click viewport to lock pointer) |
| **Fire Pistol** | Tap **`FIRE`** button | **Left Click**, **`Space`**, or **`F`** |
| **Command VIP (`MOVE` / `HOLD`)** | Tap **`VIP HOLD`** / **`VIP MOVE`** button | **Right Click** or **`E`** |
| **Tactical Reload (1.2s)** | Tap **`RELOAD`** button | **`R`** (or auto-reload on empty) |
| **Focus Mode (50% Slow-Mo)** | Tap **`SLOW-MO`** button (toggle) | Hold **`Shift`** |
| **Pause / Briefing** | Tap **`PAUSE`** in top bar | **`Esc`** or **`P`** |

---

## Tech Stack & Local Development

- **Engine & Rendering:** Three.js (`WebGLRenderer`, skeletal `AnimationMixer` rigs, PMREM environment reflections, zero-GC pooled rain/steam/spark particles)
- **Frontend & HUD:** React 19, TypeScript, Tailwind CSS v4, custom SVG vector tactical reticles
- **Audio:** Zero-dependency procedural Web Audio API sound synthesizer (rain ambience, suppressed/heavy gunshots, laser lock warnings, radio chirps, Kevlar impacts)

```bash
# Install dependencies
npm install

# Run local development server
npm run dev

# Run gameplay rules unit test suite
node --import tsx --test src/game/rules.test.ts

# Build production bundle
npm run build
```

---

## Credits & License

- **Creator, Game Design & Engineering:** **Distracto** ([@iamdistracto](https://github.com/iamdistracto) · [itch.io](https://iamdistracto.itch.io/save-the-girl))
- **3D Character, Animation & Weapon Models:** [Quaternius](https://quaternius.com/) — licensed under **CC0 1.0 Universal (Public Domain)**
