import bcrypt from "bcryptjs";
import { findUserByEmail, insertUser, normalizeEmail } from "./userRepository.js";

export async function bootstrapAdminAccount({ name, email, password } = {}) {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const normalizedEmail = normalizeEmail(email);

  if (!trimmedName || trimmedName.length > 80) {
    throw new Error("Admin name is required (up to 80 characters).");
  }
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("A valid administrator email address is required.");
  }
  if (typeof password !== "string" || password.length < 10) {
    throw new Error("Administrator password must be at least 10 characters long.");
  }

  const existing = await findUserByEmail(normalizedEmail);
  if (existing) {
    throw new Error(
      `An account with this email already exists (role: ${existing.role}). Refusing to overwrite or escalate.`
    );
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const adminUser = {
    id: `admin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: trimmedName,
    email: normalizedEmail,
    password: passwordHash,
    role: "admin",
    authProvider: "local",
    accountStatus: "active",
    createdAt: new Date().toISOString(),
  };

  try {
    await insertUser(adminUser);
  } catch (error) {
    if (error?.code === 11000) {
      throw new Error("An account with this email already exists. Refusing to overwrite.");
    }
    throw error;
  }

  return {
    id: adminUser.id,
    name: adminUser.name,
    email: adminUser.email,
    role: adminUser.role,
    accountStatus: adminUser.accountStatus,
    createdAt: adminUser.createdAt,
  };
}
