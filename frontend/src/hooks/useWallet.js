import { useAccount, useWalletClient, usePublicClient } from 'wagmi';

export function useWallet() {
  const account = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();

  return {
    account,
    walletClient,
    publicClient
  };
}
