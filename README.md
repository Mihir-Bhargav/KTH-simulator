<div align="center">

# KTH Walk

**Walk around the KTH Royal Institute of Technology campus in Stockholm, right in your browser.**

<img src="docs/title.jpg" alt="KTH Walk title screen" width="860">

</div>

An unofficial, walkable 3D recreation of the KTH main campus, built with **Three.js** and laid out from **OpenStreetMap** data. Spawn outside Tekniska högskolan, stroll up to the Entré, find the golden crest on the main building, and wander through the Borggården gate. It's winter in Stockholm, so expect snow.

<table>
  <tr>
    <td><img src="docs/main-building.jpg" alt="The main building and its crest"></td>
    <td><img src="docs/borggarden-gate.jpg" alt="Borggården gate with flags and poplars"></td>
  </tr>
  <tr>
    <td align="center"><sub>The main building, crest and Christmas tree</sub></td>
    <td align="center"><sub>Borggården gate, flags and poplars</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/metro-escalators.jpg" alt="Escalators at Tekniska högskolan metro station"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub>Looking up the escalators at Tekniska högskolan</sub></td>
  </tr>
</table>

## Features

- The campus, the Entré plaza, the old main building and gate, the metro station and the student cafés
- Day and night cycle, winter snow and summer, toggled with `K`
- A full-screen map with search and click-to-teleport
- Walk, run, jump or hop on a bike, among people and traffic

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` | Move |
| `Shift` | Run |
| Drag mouse | Look around |
| `Space` | Jump |
| `B` | Bike |
| `M` | Map and teleport |
| `T` | Change the time of day |
| `K` | Winter or summer |
| `G` | Graphics quality |

## Run it locally

```bash
npm install
npm run dev
```

Then open the address Vite prints. To make a production build, run `npm run build`. The result is in `dist/`.

---

<sub>Unofficial fan project, not affiliated with KTH. Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors. The KTH logo belongs to KTH.</sub>
