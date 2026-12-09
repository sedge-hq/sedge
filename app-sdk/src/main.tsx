import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { SedgeTheme } from '@/sedge';
// The app's own entry, resolved by the build.
import App from '@app/app';

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <SedgeTheme>
            <App />
        </SedgeTheme>
    </StrictMode>,
);
