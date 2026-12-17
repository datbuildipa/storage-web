export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
  html_url: string;
  type: string;
  public_repos?: number;
  total_private_repos?: number;
  owned_private_repos?: number;
}

export interface GitHubRepoPermissions {
  admin: boolean;
  maintain?: boolean;
  push: boolean;
  triage?: boolean;
  pull: boolean;
}

export interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  html_url: string;
  description: string | null;
  default_branch: string;
  size: number; // KB reported by GitHub for git objects
  updated_at: string;
  pushed_at: string | null;
  owner: {
    login: string;
    avatar_url: string;
  };
  permissions?: GitHubRepoPermissions;
  archived?: boolean;
  disabled?: boolean;
}

export interface GitHubReleaseAsset {
  id: number;
  url: string; // API endpoint for asset
  browser_download_url: string;
  name: string;
  label: string | null;
  state: 'uploaded' | 'starter';
  content_type: string;
  size: number;
  download_count: number;
  created_at: string;
  updated_at: string;
}

export interface GitHubRelease {
  id: number;
  url: string;
  upload_url: string;
  html_url: string;
  tag_name: string;
  target_commitish: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  created_at: string;
  published_at: string | null;
  assets: GitHubReleaseAsset[];
}

export interface GitHubRateLimitResource {
  limit: number;
  used: number;
  remaining: number;
  reset: number; // Unix epoch seconds
}

export interface GitHubRateLimitResponse {
  resources: {
    core: GitHubRateLimitResource;
    search?: GitHubRateLimitResource;
    graphql?: GitHubRateLimitResource;
  };
  rate: GitHubRateLimitResource;
}

export interface GitHubContentFileResponse {
  type: 'file';
  encoding: 'base64' | string;
  size: number;
  name: string;
  path: string;
  content?: string;
  sha: string;
  url: string;
  download_url: string | null;
}

export interface GitHubContentWriteResponse {
  content: {
    name: string;
    path: string;
    sha: string;
    size: number;
  };
  commit: {
    sha: string;
    message: string;
  };
}
