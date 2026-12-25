
export type UserStatus = 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'DENIED';
export type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'RESELLER' | 'SUB_RESELLER';

export interface AdminAccount {
  id: string;
  username: string;
  password?: string;
  name: string;
  role: AdminRole;
  partnerCode: string;
  balance: number;
  phone?: string; 
  parentId?: string;
  parentName?: string;
  parentPartnerCode?: string;
  allowedPackages?: string[]; 
  packagePricing?: Record<string, number>; 
  ottPricing?: Record<string, number>;
  createdAt: any;
}

export interface User {
  id: string;
  name: string;
  macAddress: string;
  userCode?: string; // 4-character unique code e.g. "A9H4"
  verifyCode?: string; // Code filled in by client app (blank initially)
  stbId?: string; 
  status: UserStatus;
  expiryDate: string | null;
  packageId: string;
  packageName: string;
  ottIncluded?: boolean;
  resellerId: string; 
  resellerName: string;
  adminId?: string; 
  adminName?: string; 
  adminPartnerCode?: string; 
  partnerCode: string; 
  createdAt: any;
  lastActive: any;
}

export interface AppRecord {
  id: string;
  name: string;
  logoUrl: string;
  downloadUrl: string;
  fileName?: string;
  fileSize?: number;
  versionName?: string;
  sourceType?: 'UPLOADED' | 'LINK';
  createdAt: any;
}

export interface NoticeRecord {
  id: string;
  title: string;
  message: string;
  isActive: boolean;
  createdAt: any;
}

export interface Package {
  id: string;
  name: string;
  price: number;
  validityDays: number;
  ottIncluded?: boolean;
  ottPrice?: number;
  channelIds: string[];
  ownerId?: string;
  ownerRole?: string;
  ownerName?: string;
}

export interface ChannelSource {
  name: string;
  url: string;
  type: 'hls' | 'dash' | 'm3u8' | 'ts';
  mimeType?: string;
  watermarkEnabled?: boolean;
  userAgent?: string;
  referrer?: string;
  headers?: Record<string, string>;
  drm?: {
    kid?: string;
    key?: string;
    licenseUrl?: string;
    licenseType?: 'clearkey' | 'widevine' | 'playready' | string;
  };
}

export interface Channel {
  id: string;
  name: string;
  logoUrl?: string;
  img?: string;
  epgUrl?: string; 
  category?: string;
  categoryId?: string;
  channelNumber?: number;
  number?: number;
  description: string;
  player: 'shaka' | 'vlc' | 'expo';
  sources: ChannelSource[];
  restreamEnabled?: boolean;
  watermarkEnabled?: boolean;
  playlistId?: string;
}

export interface ExternalChannel {
  id: string;
  name: string;
  url: string;
  logo: string;
  group: string;
  playlistId: string;
  playlistName: string;
  targetCategoryId: string;
  targetCategoryName: string;
  assignedAt: string;
  userAgent?: string;
  referrer?: string;
  headers?: Record<string, string>;
  drm?: any;
  watermarkEnabled?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  url: string;
  categoryId: string;
  channelCount: number;
  syncStrategy: 'IMPORT' | 'EXTERNAL';
  defaultPlayer: 'shaka' | 'vlc' | 'expo';
  createdAt: any;
  lastSynced: any;
  externalChannels?: ExternalChannel[];
}

export interface Category {
  id: string;
  name: string;
}

export interface BalanceTransaction {
  id: string;
  resellerId: string;
  resellerName: string;
  senderId?: string;
  senderName?: string;
  type: 'CREDIT' | 'DEBIT';
  amount: number;
  description: string;
  timestamp: any;
}
