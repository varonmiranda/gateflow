import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../api';

const DEFAULT_PROFILE = {
  profile_id: 'SAP_ECC_S4',
  display_name: 'SAP ECC / S/4HANA',
  short_tag: 'SAP-MM',
  adapter_type: 'MOCK_ERP',
  commitment_label: 'Scheduling Agreement (ME38)',
  shipment_label: 'ASN / Inbound Delivery',
  approver_group_label: 'Purchasing Group (T024)',
  receipt_label: 'GRN (MIGO)',
  quarantine_loc: 'SLOC-Q001',
  webhook_url: '',
  buyer_value_cap_usd: 10000,
  exec_value_cap_usd: 50000,
  field_mapping: {},
};

const ERPConfigContext = createContext({
  activeProfileId: 'SAP_ECC_S4',
  profile: DEFAULT_PROFILE,
  profiles: [DEFAULT_PROFILE],
  loading: false,
  refreshConfig: async () => {},
  switchProfile: async () => {},
  updateProfile: async () => {},
});

export function ERPConfigProvider({ children }) {
  const [activeProfileId, setActiveProfileId] = useState('SAP_ECC_S4');
  const [profile, setProfile] = useState(DEFAULT_PROFILE);
  const [profiles, setProfiles] = useState([DEFAULT_PROFILE]);
  const [loading, setLoading] = useState(true);

  const applyResponse = (res) => {
    if (!res) return;
    setActiveProfileId(res.active_profile);
    if (res.profile) setProfile(res.profile);
    if (Array.isArray(res.profiles)) setProfiles(res.profiles);
  };

  const refreshConfig = useCallback(async () => {
    try {
      const res = await api.getErpConfig();
      applyResponse(res);
    } catch {
      // Keep safe defaults if API is still warming up
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshConfig();
  }, [refreshConfig]);

  const switchProfile = useCallback(async (profileId) => {
    const res = await api.patchErpConfig({ active_profile: profileId });
    applyResponse(res);
    return res;
  }, []);

  const updateProfile = useCallback(async (patch) => {
    const res = await api.patchErpConfig(patch);
    applyResponse(res);
    return res;
  }, []);

  return (
    <ERPConfigContext.Provider
      value={{
        activeProfileId,
        profile,
        profiles,
        loading,
        refreshConfig,
        switchProfile,
        updateProfile,
      }}
    >
      {children}
    </ERPConfigContext.Provider>
  );
}

export function useERPConfig() {
  return useContext(ERPConfigContext);
}
