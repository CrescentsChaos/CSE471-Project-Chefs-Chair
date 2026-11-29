// TEMPORARY DEV AUTH.
// It trusts two headers sent by the React dev bar:  x-user-id  and  x-user-role.
// When the real login system (JWT) is merged, only change the body of `protect`
// so it verifies the token and sets  req.user = { id, role }.
// Everything else in this module keeps working because it only reads req.user.

const protect = (req, res, next) => {
  const id = req.headers['x-user-id'] || 'dev-owner';
  const role = req.headers['x-user-role'] || 'owner';
  req.user = { id, role }; // role: 'customer' | 'owner' | 'admin'
  next();
};

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'You do not have permission to do this' });
  }
  next();
};

module.exports = { protect, requireRole };
