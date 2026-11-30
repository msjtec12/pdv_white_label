/**
 * Konnexy PDV Core — Mobile & Touchscreen Readiness (Phase 7)
 *
 * Suporte a dispositivos Android, tablets industriais e terminais touchscreen:
 * - Detecção de toque e fator de forma.
 * - Suporte a teclado numérico virtual para caixas touch.
 * - Desativação de zoom indesejado de duplo clique em ambientes de produção.
 */

export interface DeviceContext {
  isTouchDevice: boolean;
  isAndroid: boolean;
  isTabletOrMobile: boolean;
  screenOrientation: "portrait" | "landscape";
  screenWidth: number;
  screenHeight: number;
}

export function detectDeviceContext(): DeviceContext {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      isTouchDevice: false,
      isAndroid: false,
      isTabletOrMobile: false,
      screenOrientation: "landscape",
      screenWidth: 1920,
      screenHeight: 1080,
    };
  }

  const userAgent = navigator.userAgent || "";
  const isAndroid = /android/i.test(userAgent);
  const isTouchDevice =
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0 ||
    (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);

  const screenWidth = window.innerWidth;
  const screenHeight = window.innerHeight;
  const isTabletOrMobile = isAndroid || screenWidth <= 1024;
  const screenOrientation = screenWidth > screenHeight ? "landscape" : "portrait";

  return {
    isTouchDevice,
    isAndroid,
    isTabletOrMobile,
    screenOrientation,
    screenWidth,
    screenHeight,
  };
}

/**
 * Previne gestos indesejados de zoom por duplo toque em caixas com tela touch.
 */
export function setupTouchscreenOptimizations(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  // Previne zoom por duplo toque em elementos touch
  document.addEventListener(
    "touchend",
    (event) => {
      const now = Date.now();
      const lastTouch = (window as unknown as { _lastTouchTime?: number })._lastTouchTime || 0;
      if (now - lastTouch <= 300) {
        // Se o elemento não for um input interativo, evita zoom nativo indesejado
        const target = event.target as HTMLElement | null;
        if (target && !["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) {
          event.preventDefault();
        }
      }
      (window as unknown as { _lastTouchTime?: number })._lastTouchTime = now;
    },
    { passive: false }
  );
}
