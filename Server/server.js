import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const app = express();


// ==========================================
// BASIC SETUP
// ==========================================

app.use(cors());
app.use(express.json());


// ==========================================
// FILE PATH SETUP
// ==========================================

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);





// ==========================================
// CREATE FILES IF THEY DON'T EXIST
// ==========================================

if (!fs.existsSync(usersFile)) {

    fs.writeFileSync(
        usersFile,
        JSON.stringify([], null, 2)
    );

}

if (!fs.existsSync(facilitiesFile)) {

    fs.writeFileSync(
        facilitiesFile,
        JSON.stringify([], null, 2)
    );

}


// ==========================================
// USER HELPER FUNCTIONS
// ==========================================

function getUsers() {

    try {

        const data = fs.readFileSync(
            usersFile,
            "utf-8"
        );

        return JSON.parse(data);

    } catch (error) {

        console.error("Unable to read users file.");

        return [];

    }

}


function saveUsers(users) {

    fs.writeFileSync(
        usersFile,
        JSON.stringify(
            users,
            null,
            2
        )
    );

}


// ==========================================
// FACILITY HELPER FUNCTIONS
// ==========================================

function getFacilities() {

    try {

        const data = fs.readFileSync(
            facilitiesFile,
            "utf-8"
        );

        return JSON.parse(data);

    } catch (error) {

        console.error(
            "Unable to read facilities file."
        );

        return [];

    }

}


function saveFacilities(facilities) {

    fs.writeFileSync(
        facilitiesFile,
        JSON.stringify(
            facilities,
            null,
            2
        )
    );

}


function saveUsers(users) {

    fs.writeFileSync(
        usersFile,
        JSON.stringify(users, null, 2)
    );
    function getFacilities() {

    try {

        const data = fs.readFileSync(
            facilitiesFile,
            "utf-8"
        );

        return JSON.parse(data);

    } catch (error) {

        console.error(
            "Unable to read facilities file."
        );

        return [];
    }

}


function saveFacilities(facilities) {

    fs.writeFileSync(
        facilitiesFile,
        JSON.stringify(
            facilities,
            null,
            2
        )
    );

}

}


// ==========================================
// HOME / TEST ROUTE
// ==========================================

app.get("/", (req, res) => {

    res.json({
        success: true,
        message:
            "Swasthya Connect backend is running."
    });

});


// ==========================================
// REGISTER
// ==========================================

app.post("/register", async (req, res) => {

    try {

        const {
            name,
            email,
            password,
            role
        } = req.body;


        // --------------------------------------
        // CHECK REQUIRED FIELDS
        // --------------------------------------

        if (
            !name ||
            !email ||
            !password ||
            !role
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "All fields are required."
            });

        }


        // --------------------------------------
        // CHECK ROLE
        // --------------------------------------

        if (
            role !== "member" &&
            role !== "worker"
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Invalid user role."
            });

        }


        const normalizedEmail =
            email.trim().toLowerCase();


        // --------------------------------------
        // HEALTH WORKER EMAIL CHECK
        // --------------------------------------

        if (
            role === "worker" &&
            !normalizedEmail.endsWith("@bitsync.in")
        ) {

            return res.status(400).json({
                success: false,
                message:
                    "Health Workers must use a @bitsync.in email."
            });

        }


        // --------------------------------------
        // PASSWORD LENGTH
        // --------------------------------------

        if (password.length < 6) {

            return res.status(400).json({
                success: false,
                message:
                    "Password must contain at least 6 characters."
            });

        }


        // --------------------------------------
        // GET USERS
        // --------------------------------------

        const users = getUsers();


        // --------------------------------------
        // CHECK EXISTING USER
        // --------------------------------------

        const existingUser =
            users.find(
                user =>
                    user.email === normalizedEmail
            );


        if (existingUser) {

            return res.status(409).json({
                success: false,
                message:
                    "An account with this email already exists."
            });

        }


        // --------------------------------------
        // HASH PASSWORD
        // --------------------------------------

        const hashedPassword =
            await bcrypt.hash(password, 10);


        // --------------------------------------
        // CREATE USER
        // --------------------------------------

        const newUser = {

            id:
                Date.now().toString(),

            name:
                name.trim(),

            email:
                normalizedEmail,

            password:
                hashedPassword,

            role:
                role,

            createdAt:
                new Date().toISOString()

        };


        // --------------------------------------
        // SAVE USER
        // --------------------------------------

        users.push(newUser);

        saveUsers(users);


        console.log("--------------------------------");
        console.log("NEW USER REGISTERED");
        console.log("Name:", newUser.name);
        console.log("Email:", newUser.email);
        console.log("Role:", newUser.role);
        console.log("--------------------------------");


        return res.status(201).json({

            success: true,

            message:
                "Account created successfully.",

            user: {

                id:
                    newUser.id,

                name:
                    newUser.name,

                email:
                    newUser.email,

                role:
                    newUser.role

            }

        });


    } catch (error) {

        console.error(
            "REGISTER ERROR:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Unable to create account."

        });

    }

});


// ==========================================
// LOGIN
// ==========================================

app.post("/login", async (req, res) => {

    try {

        const {
            email,
            password,
            role
        } = req.body;


        // --------------------------------------
        // CHECK INPUT
        // --------------------------------------

        if (
            !email ||
            !password ||
            !role
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "Email, password and role are required."

            });

        }


        const normalizedEmail =
            email.trim().toLowerCase();


        // --------------------------------------
        // FIND USER
        // --------------------------------------

        const users = getUsers();


        const user =
            users.find(
                existingUser =>
                    existingUser.email ===
                    normalizedEmail
            );


        if (!user) {

            return res.status(401).json({

                success: false,

                message:
                    "Account not found. Please register first."

            });

        }


        // --------------------------------------
        // CHECK ROLE
        // --------------------------------------

        if (user.role !== role) {

            return res.status(401).json({

                success: false,

                message:
                    "This account does not belong to the selected role."

            });

        }


        // --------------------------------------
        // CHECK PASSWORD
        // --------------------------------------

        const passwordMatch =
            await bcrypt.compare(
                password,
                user.password
            );


        if (!passwordMatch) {

            return res.status(401).json({

                success: false,

                message:
                    "Incorrect password."

            });

        }


        // --------------------------------------
        // LOGIN SUCCESS
        // --------------------------------------

        console.log("--------------------------------");
        console.log("USER LOGIN");
        console.log("Name:", user.name);
        console.log("Email:", user.email);
        console.log("Role:", user.role);
        console.log("--------------------------------");


        return res.json({

            success: true,

            message:
                "Login successful.",

            user: {

                id:
                    user.id,

                name:
                    user.name,

                email:
                    user.email,

                role:
                    user.role

            }

        });


    } catch (error) {

        console.error(
            "LOGIN ERROR:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Unable to login."

        });

    }

});


// ==========================================
// GET USERS
// ==========================================
// Used by the Health Worker dashboard
// to see registered community members.
// ==========================================

app.get("/users", (req, res) => {

    try {

        const users = getUsers();


        const safeUsers =
            users.map(user => ({

                id:
                    user.id,

                name:
                    user.name,

                email:
                    user.email,

                role:
                    user.role,

                createdAt:
                    user.createdAt

            }));


        return res.json({

            success: true,

            users:
                safeUsers

        });


    } catch (error) {

        console.error(
            "USERS ERROR:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Unable to load users."

        });

    }

});
// ==========================================
// GET FACILITIES
// ==========================================

app.get("/facilities", (req, res) => {

    try {

        const facilities =
            getFacilities();

        return res.json({

            success: true,

            facilities:
                facilities

        });

    } catch (error) {

        console.error(
            "FACILITIES ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to load facilities."

        });

    }

});



// ==========================================
// ADD FACILITY
// ==========================================

app.post("/facilities", (req, res) => {

    try {

        const {
            name,
            location,
            type,
            phone
        } = req.body;


        // CHECK REQUIRED FIELDS

        if (
            !name ||
            !location ||
            !type ||
            !phone
        ) {

            return res.status(400).json({

                success: false,

                message:
                    "All facility fields are required."

            });

        }


        const facilities =
            getFacilities();


        // CREATE FACILITY

        const newFacility = {

            id:
                Date.now().toString(),

            name:
                name.trim(),

            location:
                location.trim(),

            type:
                type.trim(),

            phone:
                phone.trim(),

            createdAt:
                new Date().toISOString()

        };


        // SAVE FACILITY

        facilities.push(
            newFacility
        );

        saveFacilities(
            facilities
        );


        console.log(
            "NEW FACILITY ADDED:",
            newFacility.name
        );


        return res.status(201).json({

            success: true,

            message:
                "Healthcare facility added successfully.",

            facility:
                newFacility

        });

    } catch (error) {

        console.error(
            "ADD FACILITY ERROR:",
            error
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to add facility."

        });

    }

});

// ==========================================
// START SERVER
// ==========================================

const PORT = 5000;

app.listen(PORT, () => {

    console.log("");
    console.log("================================");
    console.log("SWASTHYA CONNECT SERVER");
    console.log("================================");

    console.log(
        `Backend: http://localhost:${PORT}`
    );

    console.log("Authentication: Enabled");
    console.log("OTP: Disabled");
    console.log("Resend: Disabled");

    console.log("================================");
    console.log("");

});
