import type { WindowPresentation } from "./WindowHostContext";

export interface WindowState {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isMinimized: boolean;
  isMaximized: boolean;
  zIndex: number;
  innerWidth?: number;
  innerHeight?: number;
}

export interface WindowOptions {
  title?: string;
  /** Remember user-adjusted normal bounds on this browser/device. Separate from route persistence. */
  persistenceKey?: string;
  initialPosition?: { x: number; y: number };
  initialSize?: { width: number; height: number };
  minWidth?: number;
  minHeight?: number;
  persistent?: boolean;
  presentation?: WindowPresentation;
  renderHeaderActions?: () => React.ReactNode;
}

export interface WindowProps {
  title?: string;
  children: React.ReactNode;
  onClose?: () => void;
  afterClose?: () => void;
  onDestroyed?: () => void;
  windowOptions?: Omit<WindowOptions, "persistent">;
  renderHeaderActions?: () => React.ReactNode;
}
