// Webcams that show a lake's ice, by lake id: picked by hand, only after looking at the view.
// Links, not photos: the FAA's camera feed refuses other sites. FAA links always open on the
// site's first view, so the note says which one to choose.
// See docs/superpowers/specs/2026-12-21-webcam-links-design.md.
export const WEBCAMS = {
  r21378422: [{ // Portage Lake
    name: "Portage Glacier (FAA)",
    url: "https://weathercams.faa.gov/map/-154.11492,59.46496,-143.56804,62.11962/cameraSite/40/details/camera/11298/",
    note: "Choose East or South to see the lake. Updates about every 10 minutes.",
  }],
  r1568486: [{ // Upper Trail Lake
    name: "Moose Pass (FAA)",
    url: "https://weathercams.faa.gov/map/-151.2,59.9,-147.5,61.1/cameraSite/34/details/camera",
    note: "Choose North to see the lake. Updates about every 10 minutes.",
  }],
  r2894495: [{ // Lake Aleknagik: West looks down the lake; East is mostly the outlet
    name: "Aleknagik (FAA)",
    url: "https://weathercams.faa.gov/map/-160.5,58.7,-156.8,59.9/cameraSite/1106/details/camera",
    note: "Choose West, North or South to see the lake. Updates about every 10 minutes.",
  }],
  r2601607: [{ // Lake Louise
    name: "Lake Louise Lodge (Windy)",
    url: "https://www.windy.com/webcams/1592842391",
    note: "Looks north across the lake.",
  }],
};

export function webcamsFor(id) {
  return Object.hasOwn(WEBCAMS, id) ? WEBCAMS[id] : [];
}
