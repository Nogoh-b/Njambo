/* Pile globale des modales ouvertes (`GameModal`) :
   - permet de superposer proprement les z-index et la touche Échap ;
   - permet aux couches d'animation sous-jacentes (ex. `PowerCardParticles`) de
     se mettre en pause dès qu'une modale recouvre l'écran, tout en laissant
     tourner les particules rendues À L'INTÉRIEUR de la modale au premier plan. */

const openModalStack: string[] = [];
const stackListeners = new Set<() => void>();

function emitStack() {
  stackListeners.forEach((listener) => listener());
}

export function subscribeOpenModalStack(listener: () => void): () => void {
  stackListeners.add(listener);
  return () => {
    stackListeners.delete(listener);
  };
}

export function pushOpenModal(id: string): void {
  if (!openModalStack.includes(id)) {
    openModalStack.push(id);
    emitStack();
  }
}

export function popOpenModal(id: string): void {
  const idx = openModalStack.indexOf(id);
  if (idx !== -1) {
    openModalStack.splice(idx, 1);
    emitStack();
  }
}

export function getOpenModalIndex(id: string): number {
  return openModalStack.indexOf(id);
}

export function getTopOpenModalId(): string | null {
  return openModalStack.length > 0 ? openModalStack[openModalStack.length - 1] ?? null : null;
}

/** Tests uniquement. */
export function __resetOpenModalStackForTests(): void {
  openModalStack.length = 0;
  stackListeners.clear();
}
