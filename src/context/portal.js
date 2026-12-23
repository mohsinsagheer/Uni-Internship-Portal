import { createContext, useContext } from 'react';

export const PortalContext = createContext();
export const usePortal = () => useContext(PortalContext);
