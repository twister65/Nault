// Native browser worker; Angular bundles this module-relative worker URL.
export const createPowWorker = () => new Worker(new URL('../../assets/lib/cpupow.js', import.meta.url));
