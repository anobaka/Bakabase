export type ImageWheelMode = "zoom" | "navigate";

const WHEEL_MODE_KEY = "bakabase.imageViewer.wheelMode.v1";
const FILMSTRIP_VISIBLE_KEY = "bakabase.imageViewer.filmstripVisible.v1";

export const readImageWheelMode = (): ImageWheelMode => {
  try {
    const saved = window.localStorage.getItem(WHEEL_MODE_KEY);

    return saved === "navigate" ? "navigate" : "zoom";
  } catch {
    return "zoom";
  }
};

export const writeImageWheelMode = (mode: ImageWheelMode): void => {
  try {
    window.localStorage.setItem(WHEEL_MODE_KEY, mode);
  } catch {
    // Ignore storage quota or private mode failures.
  }
};

export const readFilmstripVisible = (): boolean => {
  try {
    const saved = window.localStorage.getItem(FILMSTRIP_VISIBLE_KEY);

    return saved === "false" ? false : true;
  } catch {
    return true;
  }
};

export const writeFilmstripVisible = (visible: boolean): void => {
  try {
    window.localStorage.setItem(FILMSTRIP_VISIBLE_KEY, String(visible));
  } catch {
    // Ignore storage quota or private mode failures.
  }
};
