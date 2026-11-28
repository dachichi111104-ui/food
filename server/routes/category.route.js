const express = require("express");
const router = express.Router();

const categoryController = require("../controllers/category.controller");
const authenticate = require("../middlewares/auth.middleware");
const authorize = require("../middlewares/authorize.middleware");
const { categoryRules } = require("../validators/admin.validator");

router.get("/", categoryController.listCategories);
router.post("/", authenticate, authorize("admin"), categoryRules, categoryController.createCategory);

module.exports = router;