import type { InjectionKey, Ref } from 'vue'

export const OVERLAY: InjectionKey<Ref<HTMLElement | null>> = Symbol('overlay')
