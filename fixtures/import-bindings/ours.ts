import express, { Request, Router } from "express";
import {
  createUser,
  deleteUser,
  findUser,
} from "./users";
import type { User } from "./types";
import { logger } from "./logger";

export const router = Router();
