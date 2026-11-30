import { handlePublicLegacyLicenseVerify } from '../../server/licenseManagement.js';

export default async function handler(req, res) {
  return handlePublicLegacyLicenseVerify(req, res);
}
