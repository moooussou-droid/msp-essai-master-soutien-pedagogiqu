import { handleAdminLegacyLicenses } from '../../server/licenseManagement.js';

export default async function handler(req, res) {
  return handleAdminLegacyLicenses(req, res);
}
