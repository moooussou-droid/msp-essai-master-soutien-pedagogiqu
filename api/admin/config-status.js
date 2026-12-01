import { handleAdminConfigStatus } from '../../server/licenseManagement.js';

export default async function handler(req, res) {
  return handleAdminConfigStatus(req, res);
}
