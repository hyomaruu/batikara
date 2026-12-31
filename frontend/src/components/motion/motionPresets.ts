import type { Transition } from 'motion/react';

// Preset gerak v2: enter cepat, exit selalu lebih cepat, tanpa pantulan berlebih.
// Semua animasi di bawah 220ms, GPU-only (transform/opacity).
export const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const EASE_EXIT: [number, number, number, number] = [0.4, 0, 1, 1];

export const T_ENTER = 0.2;
export const T_EXIT = 0.13;
export const T_TAP = 0.09;

export const SPRING_TAB: Transition = { type: 'spring', stiffness: 520, damping: 38, mass: 0.8 };

export const TRANSITION_ENTER: Transition = { duration: T_ENTER, ease: EASE_OUT_EXPO };
export const TRANSITION_EXIT: Transition = { duration: T_EXIT, ease: EASE_EXIT };

export const OVERLAY_ENTER: Transition = { duration: 0.18, ease: EASE_OUT_EXPO };
export const OVERLAY_EXIT: Transition = { duration: 0.12, ease: EASE_EXIT };
