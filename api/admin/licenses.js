import { handleAdminLicenses } from '../../server/licenseManagement.js';

export default async function handler(req, res) {
  return handleAdminLicenses(req, res);
}
