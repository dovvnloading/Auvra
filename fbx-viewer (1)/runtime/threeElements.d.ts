/**
 * The scene elements (`<group>`, `<mesh>`, `<primitive>`, …) for React's own JSX types.
 *
 * @react-three/fiber 8.18 declares them only on a global `JSX` namespace. React 19's types have no
 * global JSX, and the automatic runtime reads `React.JSX`, so they are declared there and on the
 * runtime modules, as fiber 8.16 did.
 */
import type { ThreeElements } from '@react-three/fiber';

declare module 'react' {
    namespace JSX {
        interface IntrinsicElements extends ThreeElements {}
    }
}

declare module 'react/jsx-runtime' {
    namespace JSX {
        interface IntrinsicElements extends ThreeElements {}
    }
}

declare module 'react/jsx-dev-runtime' {
    namespace JSX {
        interface IntrinsicElements extends ThreeElements {}
    }
}
