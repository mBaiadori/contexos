export interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  children?: TreeNode[];
  title?: string;
  categories?: string;
  category?: string;
  status?: string;
  last_modified?: number;
  ai_policy?: 'allow_external' | 'local_only' | 'deny';
  classification?: string;
}
