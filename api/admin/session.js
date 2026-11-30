import { handleAdminSession } from '../../server/licenseManagement.js';

export default async function handler(req, res) {
  return handleAdminSession(req, res);
}
