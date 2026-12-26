// Downloads the unmodified FlightGear source files (GPL-2.0) at fixed commits into assets-src/aircraft/.
// usage: node dev/aircraft-build/fetch.mjs        (files that are already there are kept)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), SRC = path.join(ROOT, 'assets-src/aircraft');
export const REPOS = {
  'a320-family': { repo: 'legoboyvdlp/A320-family', commit: '5f03ec47266e223f613dc52fca0d6731f8266948', files: `
    LICENSE README.md README.copyright.md Docs/THANKS.md
    Models/A320-common.xml Models/A320-200-CFM.xml Models/A320-interior.xml
    Models/Fuselage/fuselage.xml Models/Fuselage/a320.cfm.xml Models/Fuselage/res/A320-216.ac Models/Fuselage/res/CFM56.ac
    Models/Fuselage/res/Fuse-Main.png Models/Fuselage/res/Static-Elements.png Models/Fuselage/res/LandingGears.png Models/Fuselage/res/engine-CFM56.png Models/Fuselage/res/placards.png
    Models/Effects/Lightmaps/Fuse-Main-Normal.png Models/Effects/Lightmaps/Engine-CFM56-Normal.png Models/Effects/Lightmaps/fd_leather-normal.png Models/Effects/Lightmaps/fin-lightmap.png
    Models/FlightDeck/a320.flightdeck.xml Models/FlightDeck/res/fd_complete.ac
    ${`111VU_112VU_tex.png A320neo.png ATC.png Audio.png Brakes.png Clock.jpg DDRMI.png ECAM.png Engine.png MCDU.png MCDU_screen.png Main-Panel.png Pedestal_Base.png Pedestal_Leather.png Pedestal_low.png Pedestal_up.png Radar.png Radio.jpg VU11x.png black-red.png brightness.png carpet2.png checklist.png cpit_5.png cpit_6.png dcdu-screen.png dcdu.png doors.png extra.png fabric2.png fcu.png fcu2.png fcu_labels.png fd_buttons.png fd_leather.png fd_main.png fd_other.png firebknd.png firebtn.png firebutton.png front_gallery_r.png iesi.png inop.png leather.png loudspeaker_grid.png main_labels.png markings.png ohpanel2-illu.png ohpanel2-tex.png pedal_2.png rear_breakers.png screen.png thr_1.png thr_lt.png trim.png`.split(' ').map((f) => 'Models/FlightDeck/res/' + f).join(' ')}` },
  c172p: { repo: 'c172p-team/c172p', commit: '66ae50bd092ab2487caea3f53fbee7640920cdb9', files: `
    LICENSE README.md NEWS.md c172p-set.xml c172p-fg1000-kap-set.xml
    Models/c172p.xml Models/c172-common.ac Models/MainRotationInterpolation.xml Models/GearScissorInterpolation.xml
    Models/fuselage.png Models/fuselage-normal.png Models/wing.png Models/wing-normal.png Models/tail.png Models/tail-normal.png
    Models/interior.png Models/panel.png Models/panel_parts.png Models/panel_parts-normal.png Models/glass-alpha.png Models/lights.png Models/prop.png Models/fuel-selector.png
    Models/Interior/Panel/c172sp-panel/c172sp-interior.ac Models/Interior/Panel/c172sp-panel/c172sp.xml Models/Interior/Panel/c172sp-panel/interior-fg1000.png Models/Interior/Panel/c172sp-panel/panel-fg1000.png
    Models/Interior/Yoke/yoke-fg1000.ac Models/Interior/Yoke/yoke-fg1000.xml Models/Interior/Yoke/yoke-fg1000.png Models/Interior/Yoke/yoke.png Models/Interior/Yoke/yoke_mount.png
    Models/Interior/Pedals/pedals.ac Models/Interior/Pedals/pedals-pilot.xml Models/Interior/Pedals/pedals-copilot.xml Models/Interior/Pedals/pedal.png
    Models/Interior/Panel/Instruments/mag-compass/mag-compass.ac Models/Interior/Panel/Instruments/mag-compass/mag-compass-float.ac Models/Interior/Panel/Instruments/mag-compass/mag-compass-fg1000.xml Models/Interior/Panel/Instruments/mag-compass/mag-compass-float-fg1000.xml Models/Interior/Panel/Instruments/mag-compass/compass-correction-card.png` },
};
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [dir, r] of Object.entries(REPOS)) {
    const jobs = r.files.split(/\s+/).filter(Boolean);
    const one = async () => { for (let f; (f = jobs.shift());) {
      const out = path.join(SRC, dir, f);
      if (fs.existsSync(out)) continue;
      const res = await fetch(`https://raw.githubusercontent.com/${r.repo}/${r.commit}/${f.split('/').map(encodeURIComponent).join('/')}`);
      if (!res.ok) throw new Error(`${res.status} ${f}`);
      fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
      console.log(dir, f);
    } };
    await Promise.all(Array.from({ length: 8 }, one));
    fs.writeFileSync(path.join(SRC, dir, 'SOURCE.txt'), `https://github.com/${r.repo}\ncommit ${r.commit}\nUnmodified files, GPL-2.0 (see LICENSE).\n`);
  }
}
