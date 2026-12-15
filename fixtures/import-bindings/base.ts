import express, { Router } from "express";
import {
  createUser,
  findUser,
} from "./users";
import type { User } from "./types";

export const router = Router();
