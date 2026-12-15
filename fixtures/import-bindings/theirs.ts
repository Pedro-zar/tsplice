import express, { Response, Router } from "express";
import {
  createUser,
  findUser,
  updateUser,
} from "./users";
import type { Session, User } from "./types";
import { metrics } from "./metrics";

export const router = Router();
