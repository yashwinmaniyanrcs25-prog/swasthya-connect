import bcrypt from "bcryptjs";
import { DATA_FILES, readCollection, withCollectionLock, writeCollection } from "./dataStore.js";

export async function bootstrapAdminAccount({
  name,
  email,
  password,
  usersFile = DATA_FILES.users,
} = {}) {
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!trimmedName || trimmedName.length > 80) {
    throw new Error("Admin name is required (up to 80 characters).");
  }
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error("A valid administrator email address is required.");
  }
  if (typeof password !== "string" || password.length < 10) {
    throw new Error("Administrator password must be at least 10 characters long.");
  }

  return withCollectionLock(usersFile, async () => {
    const users = readCollection(usersFile);
    const existing = users.find((u) => (u.email || "").toLowerCase() === normalizedEmail);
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

    users.push(adminUser);
    writeCollection(usersFile, users);

    return {
      id: adminUser.id,
      name: adminUser.name,
      email: adminUser.email,
      role: adminUser.role,
      accountStatus: adminUser.accountStatus,
      createdAt: adminUser.createdAt,
    };
  });
}
