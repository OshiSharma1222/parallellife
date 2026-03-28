import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PrivyProvider } from '@privy-io/react-auth';
import { WagmiProvider, createConfig, http } from 'wagmi';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { injected } from 'wagmi/connectors';
import { defineChain } from 'viem';
import './index.css';
import App from './App.jsx';

const queryClient = new QueryClient();

const monadTestnet = defineChain({
  id: Number(import.meta.env.VITE_MONAD_CHAIN_ID || 10143),
  name: 'Monad Testnet',
  nativeCurrency: {
    name: 'MON',
    symbol: 'MON',
    decimals: 18
  },
  rpcUrls: {
    default: {
      http: [import.meta.env.VITE_MONAD_RPC || 'https://testnet-rpc.monad.xyz']
    }
  }
});

const wagmiConfig = createConfig({
  chains: [monadTestnet],
  connectors: [injected()],
  transports: {
    [monadTestnet.id]: http(import.meta.env.VITE_MONAD_RPC || 'https://testnet-rpc.monad.xyz')
  }
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <PrivyProvider
      appId={import.meta.env.VITE_PRIVY_APP_ID || 'replace-with-privy-app-id'}
      config={{
        embeddedWallets: {
          createOnLogin: 'users-without-wallets'
        },
        loginMethods: ['wallet', 'email'],
        appearance: {
          theme: 'dark',
          accentColor: '#00f5a0'
        }
      }}
    >
      <WagmiProvider config={wagmiConfig}>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </WagmiProvider>
    </PrivyProvider>
  </StrictMode>,
);
