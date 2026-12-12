import type { MorpheBridgeApi } from '../main/preload';

declare global {
  interface Window {
    morphe: MorpheBridgeApi;
  }
}

export {};
